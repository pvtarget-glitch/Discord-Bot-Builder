#!/usr/bin/env python3
"""Private, stopped-writer Compose backup/restore. Python stdlib only."""
import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
CONFIG_KEYS = ("APP_ORIGIN", "APP_SECRET", "HTTP_ALLOWED_HOSTS", "DISCORD_TOKEN",
               "DISCORD_CLIENT_SECRET", "OWNER_DISCORD_ID", "PORT", "BIND_IP")
LIMIT = 16 * 1024**3
MEMBERS = {"database.dump", "volumes.tar", "deployment.env", "manifest.json"}
IMAGE = re.compile(r"uploads/embeds/(?:[1-9][0-9]{15,19}/)?[0-9a-fA-F-]{36}\.webp")
IMAGE_NAME = re.compile(r"[0-9a-fA-F]{8}-(?:[0-9a-fA-F]{4}-){3}[0-9a-fA-F]{12}\.webp")
DIR = re.compile(r"uploads/embeds/[1-9][0-9]{15,19}")


class Failure(Exception):
    pass


def require(condition, message):
    if not condition:
        raise Failure(message)


def call(args, *, inp=None, out=None, capture=False, env=None):
    """Do not print raw Docker/PG diagnostics; they may contain credentials."""
    result = subprocess.run(args, cwd=ROOT, stdin=inp, stdout=subprocess.PIPE if capture else (out or subprocess.DEVNULL),
                            stderr=subprocess.DEVNULL, env=env, check=False)
    require(result.returncode == 0, "Docker/Compose operation failed: " + args[0])
    return result.stdout.decode("utf-8") if capture else None


class Compose:
    def __init__(self, project, envfile):
        require(bool(re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,62}", project)), "Invalid explicit project name")
        require(envfile.is_file() and not envfile.is_symlink(), "Use a regular deployment env file")
        require(not (envfile.stat().st_mode & 0o077), "Env file must be private (chmod 600)")
        self.name = project
        self.envfile = envfile
        self.env = {k: v for k, v in os.environ.items() if k not in CONFIG_KEYS and not k.startswith("COMPOSE_")}
        self.prefix = ["docker", "compose", "-f", str(ROOT / "docker-compose.yml"),
                       "--project-directory", str(ROOT), "--project-name", project, "--env-file", str(envfile)]

    def run(self, *args, **kw):
        return call(self.prefix + list(args), env=self.env, **kw)

    def effective(self):
        return json.loads(self.run("config", "--format", "json", capture=True))["services"]["bot"]["environment"]

    def absent(self):
        label = "label=com.docker.compose.project=" + self.name
        # Refuse even a stopped project or old orphan volume; also catch the default project resource names.
        for args in (["docker", "ps", "-aq", "--filter", label],
                     ["docker", "volume", "ls", "-q", "--filter", label],
                     ["docker", "network", "ls", "-q", "--filter", label]):
            require(not call(args, capture=True, env=self.env).strip(), "Restore target already exists; choose a fresh project")
        existing = call(["docker", "volume", "ls", "-q"], capture=True, env=self.env).splitlines()
        require(not any(v.startswith(self.name + "_") for v in existing), "Restore target volumes already exist")


def digest(file):
    with file.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def regular_name(name):
    p = PurePosixPath(name)
    return not p.is_absolute() and ".." not in p.parts and "." not in p.parts and str(p) == name


def validate_volumes(file):
    names = set()
    total = 0
    with tarfile.open(file, "r:") as t:
        for member in t:
            name = member.name.rstrip("/")
            require(regular_name(name) and name not in names and not (member.mode & 0o7000), "Unsafe or duplicate volume archive member")
            names.add(name)
            total += member.size
            require(total <= LIMIT, "Volume archive exceeds size limit")
            if member.isdir():
                require(name in {"state", "dbcred", "uploads", "uploads/embeds"} or DIR.fullmatch(name),
                        "Unexpected volume directory")
            else:
                require(member.type == tarfile.REGTYPE and member.size > 0, "Only nonempty regular files may be restored")
                require(name in {"state/app-key", "state/setup-code", "dbcred/password"} or
                        (IMAGE.fullmatch(name) and IMAGE_NAME.fullmatch(PurePosixPath(name).name)),
                        "Unexpected volume file")
                if name.startswith(("state/", "dbcred/")):
                    import base64
                    require(member.size <= 128, "Unexpected secret file length")
                    value = t.extractfile(member).read()
                    if name == "dbcred/password":
                        require(re.fullmatch(rb"[a-f0-9]{64}", value), "Invalid database credential file")
                    else:
                        try:
                            require(len(base64.b64decode(value, validate=True)) == 32, "Invalid state secret")
                        except ValueError:
                            raise Failure("Invalid state secret") from None
    require({"state/setup-code", "dbcred/password", "uploads/embeds"} <= names, "Incomplete recovery set")
    return "state/app-key" in names


def unpack(archive, temporary):
    require(archive.is_file() and not archive.is_symlink(), "Use a regular backup archive")
    total = 0
    seen = set()
    with tarfile.open(archive, "r:gz") as t:
        for m in t:
            require(m.name in MEMBERS and m.name not in seen and m.type == tarfile.REGTYPE, "Invalid backup member")
            seen.add(m.name)
            total += m.size
            require(m.size > 0 and total <= LIMIT, "Backup too large or empty")
            require(m.name not in {"manifest.json", "deployment.env"} or m.size <= 1024 * 1024, "Invalid backup metadata size")
            with (temporary / m.name).open("xb") as out:
                shutil.copyfileobj(t.extractfile(m), out)
        require(seen == MEMBERS, "Incomplete backup")
    manifest = json.loads((temporary / "manifest.json").read_text())
    require(isinstance(manifest, dict) and manifest.get("format") == 1 and isinstance(manifest.get("sha256"), dict) and set(manifest["sha256"]) == MEMBERS - {"manifest.json"}, "Invalid backup manifest")
    for n, expected in manifest["sha256"].items():
        require(isinstance(expected,str) and digest(temporary / n) == expected, "Backup checksum mismatch")
    with (temporary / "database.dump").open("rb") as f:
        require(f.read(5) == b"PGDMP", "Invalid PostgreSQL archive")
    return validate_volumes(temporary / "volumes.tar")


def backup(c, archive, temporary):
    archive.parent.mkdir(parents=True, exist_ok=True)
    require(not archive.exists() and not archive.is_symlink(), "Backup path already exists")
    # Verify a running writer exists and restart exactly that writer after the snapshot.
    require(c.run("ps", "--status", "running", "-q", "bot", capture=True).strip(), "Start and verify the source project first")
    require(c.run("ps", "--status", "running", "-q", "postgres", capture=True).strip(), "PostgreSQL must be running")
    cfg = c.effective()
    # Do not silently substitute environment overrides for what the running container used.
    cid = c.run("ps", "-q", "bot", capture=True).strip()
    live = json.loads(call(["docker", "inspect", "--format", "{{json .Config.Env}}", cid], capture=True, env=c.env))
    live = dict(item.split("=", 1) for item in live if "=" in item)
    for k in CONFIG_KEYS[:-2]:
        require(str(cfg.get(k, "")) == live.get(k, ""), "Env file differs from running project; reconcile before backup")
    shutil.copyfile(c.envfile, temporary / "deployment.env")
    # An empty env file is allowed (Compose defaults); retain a valid non-empty file member.
    if not (temporary / "deployment.env").stat().st_size:
        (temporary / "deployment.env").write_text("# default Compose environment\n")
    try:
        c.run("stop", "-t", "45", "bot")
        require(not c.run("ps", "--status", "running", "-q", "bot", capture=True).strip(), "Cannot quiesce source writer")
        with (temporary / "database.dump").open("xb") as dump:
            c.run("exec", "-T", "postgres", "pg_dump", "-U", "builder", "-d", "builder", "-Fc", "--no-owner", "--no-acl", out=dump)
        with (temporary / "volumes.tar").open("xb") as out:
            c.run("run", "--rm", "--no-deps", "-T", "maintenance",
                  "tar", "-C", "/app", "-cf", "-", "state", "uploads", "dbcred", out=out)
        has_key = validate_volumes(temporary / "volumes.tar")
        require(has_key or bool(cfg.get("APP_SECRET")), "Missing encryption key")
        require((temporary / "database.dump").stat().st_size > 5, "PostgreSQL dump missing")
        (temporary / "manifest.json").write_text(json.dumps({"format": 1, "sha256": {
            n: digest(temporary / n) for n in sorted(MEMBERS - {"manifest.json"})
        }}, indent=2))
        # Stage beside destination and publish without overwrite using a hard link.
        fd, stage = tempfile.mkstemp(prefix=".builder-backup-", dir=archive.parent)
        try:
            with os.fdopen(fd, "wb") as stream:
                with tarfile.open(fileobj=stream, mode="w:gz") as t:
                    for n in sorted(MEMBERS):
                        t.add(temporary / n, arcname=n, recursive=False)
                stream.flush()
                os.fsync(stream.fileno())
            os.link(stage, archive)
        finally:
            os.unlink(stage)
    finally:
        c.run("start", "bot")
    print("Private backup created; source bot restarted.")


def restore(c, archive, temporary):
    c.absent()
    has_key = unpack(archive, temporary)
    old = Compose(c.name, temporary / "deployment.env")
    original, target = old.effective(), c.effective()
    for k in CONFIG_KEYS:
        if k not in ("APP_ORIGIN", "PORT", "BIND_IP"):
            require(str(original.get(k, "")) == str(target.get(k, "")), "Restore environment differs from the archived secret/policy configuration")
    require(has_key or bool(target.get("APP_SECRET")), "Encryption key missing")
    # Build and prepare a totally new project, never a previously used named volume.
    c.run("build", "bot")
    c.absent()
    # Repack only validated regular files/dirs, not hostile tar metadata (PAX attrs,
    # links, devices, ownership or setuid modes). Docker receives a canonical tar.
    canonical_tar = temporary / "canonical.tar"
    with tarfile.open(temporary / "volumes.tar", "r:") as source, tarfile.open(canonical_tar, "w", format=tarfile.GNU_FORMAT) as cleaned:
        for member in source:
            clean = tarfile.TarInfo(member.name.rstrip("/"))
            clean.type = tarfile.DIRTYPE if member.isdir() else tarfile.REGTYPE
            clean.size = 0 if member.isdir() else member.size
            clean.mode = (0o755 if clean.name == "dbcred" else 0o700) if member.isdir() else (0o444 if clean.name == "dbcred/password" else 0o600)
            cleaned.addfile(clean, None if member.isdir() else source.extractfile(member))
    with canonical_tar.open("rb") as stream:
        c.run("run", "--rm", "--no-deps", "-T", "maintenance",
              "tar", "-C", "/app", "--no-same-owner", "-xf", "-", inp=stream)
    c.run("up", "-d", "--wait", "--wait-timeout", "120", "postgres", "redis")
    # Fresh PostgreSQL: no --clean / no dropping any existing object.
    with (temporary / "database.dump").open("rb") as dump:
        c.run("exec", "-T", "postgres", "pg_restore", "-U", "builder", "-d", "builder",
              "--exit-on-error", "--single-transaction", "--no-owner", "--no-acl", inp=dump)
    print("Restore complete. Bot deliberately left stopped. Verify the isolated target before starting it.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["backup", "restore"])
    parser.add_argument("--project", required=True, help="exact Compose project name")
    parser.add_argument("--env-file", required=True, type=Path)
    parser.add_argument("--archive", required=True, type=Path)
    parser.add_argument("--fresh-target", action="store_true", help="explicitly authorize restore to a new project")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        archive = args.archive.absolute()
        c = Compose(args.project, args.env_file.absolute())
        with (ROOT / ".maintenance.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with tempfile.TemporaryDirectory(prefix="builder-recovery-") as d:
                temporary = Path(d)
                if args.operation == "backup":
                    backup(c, archive, temporary)
                else:
                    require(args.fresh_target, "Restore requires --fresh-target and an unused explicit project name")
                    restore(c, archive, temporary)
    except (Failure, OSError, tarfile.TarError, ValueError, KeyError, TypeError, AttributeError) as error:
        # Never output raw archive/JSON/OS diagnostics (could contain secret values).
        print(str(error) if isinstance(error, Failure) else "Backup/restore validation or system operation failed", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

