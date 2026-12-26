#!/usr/bin/env python3
"""Archive validation on synthetic files; never uses Docker."""
import base64
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import recovery

def add(t, name, data):
    m=tarfile.TarInfo(name)
    if data is None:
        m.type=tarfile.DIRTYPE;m.mode=0o700
        t.addfile(m)
    else:
        m.size=len(data);m.mode=0o600
        t.addfile(m, io.BytesIO(data))

class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.path=Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        self.secret=base64.b64encode(b"!"*32)
    def volumes(self,name="volumes.tar",exception=None):
        p=self.path/name
        with tarfile.open(p,"w") as t:
            for n in ("state","dbcred","uploads","uploads/embeds"): add(t,n,None)
            add(t,"state/app-key",self.secret)
            add(t,"state/setup-code",self.secret)
            add(t,"dbcred/password",b"a"*64)
            if exception:
                exception(t)
        return p
    def archive(self,volumes,corrupt=False):
        members={"database.dump":b"PGDMPfake","volumes.tar":volumes.read_bytes(),"deployment.env":b"# defaults"}
        sums={n:hashlib.sha256(v).hexdigest() for n,v in members.items()}
        members["manifest.json"]=json.dumps({"format":1,"sha256":sums}).encode()
        if corrupt: members["database.dump"]+=b"x"
        p=self.path/"backup.tar.gz"
        with tarfile.open(p,"w:gz") as t:
            for n,v in members.items():add(t,n,v)
        return p
    def test_roundtrip(self):
        p=self.path/"unpacked";p.mkdir()
        self.assertTrue(recovery.unpack(self.archive(self.volumes()), p))
    def test_corruption(self):
        p=self.path/"unpacked";p.mkdir()
        with self.assertRaisesRegex(recovery.Failure,"checksum"):
            recovery.unpack(self.archive(self.volumes(),True),p)
    def test_paths_and_symlink(self):
        for i,bad in enumerate(["../outside","uploads/embeds/../../../state/app-key","/etc/passwd","uploads/embeds/garbage"]):
            with self.assertRaises(recovery.Failure):
                recovery.validate_volumes(self.volumes("bad"+str(i),lambda t:add(t,bad,b"not restored")))
        def link(t):
            m=tarfile.TarInfo("uploads/embeds/11111111-2222-3333-4444-555555555555.webp");m.type=tarfile.SYMTYPE;m.linkname="/etc/passwd";t.addfile(m)
        with self.assertRaises(recovery.Failure):recovery.validate_volumes(self.volumes("symlink",link))

if __name__=="__main__":unittest.main()
