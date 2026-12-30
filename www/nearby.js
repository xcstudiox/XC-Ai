// Serverless, non-trickle WebRTC. Only data channels, never media tracks.
// Pairing codes contain public DTLS fingerprints and short-lived ICE details.
window.XCNearby=(()=>{
  const limit=4*1024*1024,chunk=16384,block=1024*1024;
  const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  function check(ok,msg='Invalid transfer data. Start again.'){if(!ok)throw Error(msg);}
  function lan(host){
    if(/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.local$/i.test(host))return true;
    const p=host.split('.');
    return p.length===4&&p.every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&+n<256)&&
      (p[0]==='10'||p[0]==='172'&&+p[1]>=16&&+p[1]<=31||p[0]==='192'&&p[1]==='168');
  }
  function encode({type,sdp}){
    const lines=sdp.split(/\r?\n/),field=k=>lines.find(s=>s.startsWith(k))?.slice(k.length);
    const hosts=lines.filter(s=>s.startsWith('a=candidate:')).map(s=>s.split(' '))
      .filter(p=>p[2].toLowerCase()==='udp'&&p[7]==='host'&&lan(p[4])).map(p=>[p[4],Number(p[5])]).slice(0,6);
    check(hosts.length,'No local Wi-Fi candidate. Connect to the same Wi-Fi or hotspot and retry.');
    return JSON.stringify(['XC1',type,field('a=ice-ufrag:'),field('a=ice-pwd:'),field('a=fingerprint:sha-256 '),field('a=setup:'),hosts]);
  }
  function decode(code,type){
    check(typeof code==='string'&&code.length<=950);
    let packet;try{packet=JSON.parse(code);}catch{throw Error('Unreadable XC code. Scan again.');}
    check(Array.isArray(packet)&&packet.length===7);
    const [tag,role,u,p,fp,setup,hosts]=packet;
    check(tag==='XC1'&&role===type&&[u,p,fp,setup].every(v=>typeof v==='string')&&
      /^[a-zA-Z0-9+/]{4,64}$/.test(u)&&/^[a-zA-Z0-9+/]{22,128}$/.test(p)&&
      /^(?:[\da-f]{2}:){31}[\da-f]{2}$/i.test(fp)&&(type==='offer'?setup==='actpass':['active','passive'].includes(setup)));
    check(Array.isArray(hosts)&&hosts.length>0&&hosts.length<=6);
    const candidates=hosts.map((pair,i)=>{
      check(Array.isArray(pair)&&pair.length===2);
      const [h,port]=pair;check(typeof h==='string'&&lan(h)&&Number.isInteger(port)&&port>=1024&&port<65536);
      return 'a=candidate:'+(i+1)+' 1 udp '+(2122260223-i)+' '+h+' '+port+' typ host';
    });
    return {type,sdp:['v=0','o=- 123456789 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE 0',
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0','a=mid:0','a=ice-ufrag:'+u,
      'a=ice-pwd:'+p,'a=fingerprint:sha-256 '+fp,'a=setup:'+setup,'a=sctp-port:5000',
      'a=max-message-size:65536',...candidates,'a=end-of-candidates',''].join('\r\n')};
  }
  const safe=name=>name.normalize('NFKC').replace(/[^a-zA-Z0-9 _.-]/g,'_').replace(/^\.+/,'').slice(0,80).trim()||'file';
  function peer(send,ui,remote=false){
    const pc=new RTCPeerConnection({iceServers:[],iceCandidatePoolSize:0});
    const ch=pc.createDataChannel('xc-file-1',{negotiated:true,id:0,ordered:true});
    ch.binaryType='arraybuffer';ch.bufferedAmountLowThreshold=65536;
    let stage='pair',timer,done=false,localOK=false,remoteOK=false,offer,answer,meta,bytes,offset=0;
    let source,sink,base=0;
    function resetTimer(){
      clearTimeout(timer);timer=setTimeout(()=>cancel('Transfer timed out. Start again.'),120000);
    }
    function close(){
      done=true;clearTimeout(timer);bytes=null;source=null;
      if(sink){sink.abort().catch(()=>{});sink=null;}
      ch.close();pc.close();
    }
    function cancel(msg='Transfer canceled.'){
      if(done)return;
      close();ui('error',msg);
    }
    function transmit(data){check(!done&&ch.readyState==='open');ch.send(JSON.stringify(data));resetTimer();}
    function proceed(){
      if(!localOK||!remoteOK)return;
      stage=remote?'authorize':send?'file':'offer';ui(stage);
    }
    async function ready(){
      if(done||stage!=='pair'||!offer||!answer||ch.readyState!=='open')return;
      stage='verify';
      const code=await sha(new TextEncoder().encode(offer+'\n'+answer));
      if(!done)ui('verify',code.slice(0,16).toUpperCase().match(/.{4}/g).join(' '));
    }
    function guard(fn){return async(...args)=>{
      if(done)return;
      try{return await fn(...args);}catch(e){cancel(e.name==='Error'?e.message:'Connection failed. Check the local network and retry.');}
    };}
    // One verified block in flight. A receiver acknowledges only after the disk write.
    async function nextBlock(){
      stage='read';base=offset;
      const part=new Uint8Array(await source.slice(base,Math.min(base+block,meta.size)).arrayBuffer());
      if(done)return;
      check(part.length===Math.min(block,meta.size-base),'Source changed or cannot be read.');
      bytes=part;stage='send';ch.onbufferedamountlow=pump;await pump();
    }
    const pump=guard(async()=>{
      if(stage!=='send')return;
      while(offset-base<bytes.length&&ch.bufferedAmount<262144){
        const part=bytes.subarray(offset-base,offset-base+chunk);ch.send(part);offset+=part.length;
      }
      resetTimer();ui('progress',offset/meta.size);
      if(source && offset-base===bytes.length){
        stage='digest';ch.onbufferedamountlow=null;
        const hash=await sha(bytes);if(done)return;
        bytes=null;stage='ack';transmit({op:'block',offset,hash});return;
      }
      if(offset===meta.size){stage='receipt';bytes=null;ch.onbufferedamountlow=null;transmit({op:'end'});}
    });
    ch.onmessage=guard(async({data})=>{
      resetTimer();
      if(typeof data!=='string'){
        check(stage==='receive'&&data instanceof ArrayBuffer&&data.byteLength===Math.min(chunk,meta.size-offset)&&data.byteLength>0);
        bytes.set(new Uint8Array(data),offset-base);offset+=data.byteLength;if(offset===meta.size||offset%262144===0)ui('progress',offset/meta.size);return;
      }
      check(data.length<512);
      const m=JSON.parse(data);
      if(m.op==='verified'){
        check(stage==='verify'&&!remoteOK&&!!m.remote===remote,'Pairing modes differ. Select PC remote on both devices.');remoteOK=true;proceed();return;
      }
      check(localOK&&remoteOK);
      if(remote){
        if(m.op==='allowed'){
          check(!send&&stage==='authorize');stage='remote';ui('control');return;
        }
        if(m.op==='result'){
          check(!send&&stage==='pending');stage='remote';ui('result',m.ok===true);return;
        }
        check(send&&stage==='remote'&&m.op==='media'&&['play','next','previous','mute','up','down'].includes(m.key));
        stage='processing';
        const ok=await ui('media',m.key);
        if(!done){stage='remote';transmit({op:'result',ok:ok===true});}
        return;
      }
      if(m.op==='offer'){
        check(stage==='offer'&&typeof m.name==='string'&&safe(m.name)===m.name&&Number.isSafeInteger(m.size)&&m.size>0&&(m.size>limit?m.stream===true:!m.stream&&/^[\da-f]{64}$/.test(m.hash)));
        meta=m;stage='accept';ui(stage,{name:m.name,size:m.size});return;
      }
      if(m.op==='accept'){
        check(stage==='wait');if(source)return nextBlock();stage='send';ch.onbufferedamountlow=pump;await pump();return;
      }
      if(m.op==='block'){
        check(stage==='receive'&&sink&&m.offset===offset&&offset-base===bytes.length);
        stage='write';
        check(await sha(bytes)===m.hash,'Block verification failed. Transfer canceled.');
        if(done)return;
        await sink.write(bytes);
        if(done)return;
        base=offset;
        if(offset===meta.size){
          stage='commit';await sink.close();sink=null;
          if(done)return;
          bytes=null;stage='verified';clearTimeout(timer);
          ui('stored');ch.send(JSON.stringify({op:'ack',offset}));return;
        }
        bytes=new Uint8Array(Math.min(block,meta.size-offset));
        stage='receive';transmit({op:'ack',offset});return;
      }
      if(m.op==='ack'){
        check(stage==='ack'&&source&&offset===m.offset);
        if(offset===meta.size){close();ui('sent');return;}
        return nextBlock();
      }
      if(m.op==='end'){
        check(!sink);
        check(stage==='receive'&&offset===meta.size);stage='check';
        check(await sha(bytes)===meta.hash,'Integrity check failed. File discarded.');
        if(done)return;
        stage='verified';transmit({op:'receipt',hash:meta.hash});
        ui('save',bytes);bytes=null;clearTimeout(timer);return;
      }
      check(m.op==='receipt'&&stage==='receipt'&&m.hash===meta.hash);
      close();ui('sent');
    });
    ch.onclose=()=>stage==='verified'?close():cancel('Peer declined, canceled or disconnected.');
    ch.onerror=()=>cancel('Data channel failed. File discarded.');
    pc.onconnectionstatechange=()=>{if(['failed','disconnected'].includes(pc.connectionState)&&stage!=='verified')cancel('Connection lost. Start again.');};
    ch.onopen=guard(ready);
    resetTimer();
    async function local(desc){
      await pc.setLocalDescription(desc);
      if(pc.iceGatheringState!=='complete')await new Promise((resolve,reject)=>{
        const id=setTimeout(()=>reject(Error('Wi-Fi discovery timed out.')),12000);
        pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete'){clearTimeout(id);resolve();}};
      });
      const code=encode(pc.localDescription);decode(code,desc.type);return code;
    }
    return {close,cancel,start:guard(async()=>{
      check(send&&!offer);offer=await local(await pc.createOffer());if(!done)ui('qr',offer);
    }),scan:guard(async code=>{
      check(stage==='pair'&&!answer);
      if(send){
        check(offer);answer=code;await pc.setRemoteDescription(decode(answer,'answer'));
      }else{
        offer=code;await pc.setRemoteDescription(decode(offer,'offer'));
        answer=await local(await pc.createAnswer());if(!done)ui('qr',answer);
      }
      await ready();
    }),confirm:guard(()=>{
      check(stage==='verify'&&!localOK);localOK=true;transmit({op:'verified',remote});proceed();
    }),allow:guard(()=>{
      check(remote&&send&&stage==='authorize');stage='remote';transmit({op:'allowed'});
    }),control:guard(key=>{
      check(remote&&!send&&stage==='remote');stage='pending';transmit({op:'media',key});
    }),file:guard(async file=>{
      check(stage==='file'&&Number.isSafeInteger(file.size)&&file.size>0,'Choose a non-empty file.');
      if(file.size>limit){
        check(typeof file.slice==='function','Large files require streaming file access.');
        source=file;meta={op:'offer',name:safe(file.name),size:file.size,stream:true};
        stage='wait';transmit(meta);ui('wait');return;
      }
      stage='hash';bytes=new Uint8Array(await file.arrayBuffer());
      check(bytes.length===file.size);
      meta={op:'offer',name:safe(file.name),size:file.size,hash:await sha(bytes)};
      if(done)return;stage='wait';transmit(meta);ui('wait');
    }),accept:guard(async(openSink)=>{
      check(stage==='accept');
      if(meta.stream){
        check(typeof openSink==='function','This receiver requires direct disk access for large files.');
        stage='opening';
        const writer=await openSink();
        if(done){await writer.abort();return;}
        sink=writer;
      }
      bytes=new Uint8Array(sink?Math.min(block,meta.size):meta.size);stage='receive';transmit({op:'accept'});ui('progress',0);
    })};
  }
  return {peer,decode,lan,safe};
})();
