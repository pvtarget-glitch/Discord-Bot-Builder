const {test}=require("node:test"), a=require("node:assert/strict");
const { EventEmitter }=require("node:events");
const {bounded}=require("../dist/engine/deadline");
const {publicIP,httpNode}=require("../dist/engine/http");
const {safeExecutionError}=require("../dist/security");
test("deadline releases rejected/hung work and absorbs late rejection",async()=>{
  let reject;
  await a.rejects(bounded(new Promise((_,r)=>reject=r),20),/deadline/);
  reject(Error("late adapter rejection"));
  a.equal(await bounded(Promise.resolve(42),25),42);
  a.equal(safeExecutionError(Error("HTTP error: synthetic-private-value")),"Operation could not be completed");
  a.equal(safeExecutionError(Error("HTTP timeout")),"HTTP timeout");
});
test("SSRF blocks special IPv6 and mixed DNS, pins HTTPS lookup, rejects redirects, aborted and invalid JSON",async t=>{
  for(const ip of ["100.64.1.1","0.0.0.0","198.18.1.1","::","::ffff:10.0.0.1","64:ff9b::a00:1","2002:7f00:1::","2001:db8::1","fc00::1","3fff::1"])
    a.equal(publicIP(ip),false,ip);
  a.equal(publicIP("2606:4700:4700::1111"),true);
  const dns=require("node:dns/promises"), https=require("node:https");
  let addresses=[{address:"1.1.1.1",family:4},{address:"127.0.0.1",family:4}], mode="ok",calls=0;
  t.mock.method(dns,"lookup",async()=>addresses);
  t.mock.method(https,"request",(u,opts,cb)=>{
    calls++;
    a.equal(u.hostname,"fixture.example");
    a.equal(opts.agent,false);
    opts.lookup(u.hostname,{all:true},(err,ips)=>a.deepEqual(ips,[{address:"1.1.1.1",family:4}]));
    const req=new EventEmitter();
    req.destroy=()=>{};
    req.end=()=>queueMicrotask(()=>{
      const res=new EventEmitter();
      res.statusCode=mode==="redirect"?302:200;
      res.headers={location:"https://127.0.0.1/private"};
      res.complete=false;
      res.destroy=()=>{};
      cb(res);
      if (mode==="redirect") return;
      if (mode==="abort") return res.emit("aborted");
      res.emit("data",Buffer.from(mode==="bad"?"invalid":"{\"ok\":true}"));
      res.complete=true; res.emit("end");
    });
    return req;
  });
  const call=()=>httpNode({url:"https://fixture.example/x",method:"GET"},["fixture.example"]);
  await a.rejects(call(),/Outbound address denied/);a.equal(calls,0);
  addresses=[{address:"1.1.1.1",family:4}];
  a.deepEqual(await call(),{ok:true});
  mode="redirect";await a.rejects(call(),/refused request/);a.equal(calls,2);
  mode="abort";await a.rejects(call(),/response failed/);
  mode="bad";await a.rejects(call(),/Expected JSON/);
});
