window.AVLOG=[]; window.VI={cb:null,listen:0};
(function(){
  var st="NONE",L=null,t=0,timer=null,url="";
  function log(x){AVLOG.push(x);}
  window.webapis={avplay:{
    open:function(u){url=u;st="IDLE";t=0;log("open "+u.replace(/^https?:\/\/[^\/]+/,"").replace(/^\/(live|movie|series)\/[^\/]+\/[^\/]+\//,"$1/"));}, close:function(){log("close");st="NONE";clearInterval(timer);}, stop:function(){if(st!=="NONE")st="IDLE";},
    setListener:function(l){L=l;}, setDisplayRect:function(){}, setDisplayMethod:function(){}, setBufferingParam:function(){}, setTimeoutForBuffering:function(){},
    setStreamingProperty:function(){}, getStreamingProperty:function(){return "";},
    prepareAsync:function(ok){var u=url;setTimeout(function(){if(u!==url||st!=="IDLE")return;st="READY";ok();},200);},
    play:function(){st="PLAYING";log("play");clearInterval(timer);timer=setInterval(function(){if(st==="PLAYING")t+=500;},500);},
    pause:function(){st="PAUSED";log("pause");}, getState:function(){return st;}, getCurrentTime:function(){return t;}, getDuration:function(){return url.indexOf("/live/")>=0?0:3600000;},
    seekTo:function(ms,ok){log("seek "+ms);t=ms;ok&&ok();}, jumpForward:function(ms){log("jf "+ms);t+=ms;}, jumpBackward:function(ms){log("jb "+ms);t=Math.max(0,t-ms);},
    getTotalTrackInfo:function(){return [];}, getCurrentStreamInfo:function(){return [];}, setSelectTrack:function(){}
  },
  voiceinteraction:{setCallback:function(c){VI.cb=c;}, listen:function(){VI.listen++;}, getVersion:function(){return "1.0";}}};
})();
