// The map is a small Leaflet page (OpenStreetMap data, no API key, works in any country).
// On phones it runs inside a WebView, on web inside an iframe; both talk to it with the
// same JSON commands:  markers · routes · fit   →   and get back:  ready · press · move
export const MAP_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>
  html,body,#map{height:100%;width:100%;margin:0;padding:0;background:#E6EAED;overflow:hidden}
  body{-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}
  .leaflet-control-attribution{font:9px/1.4 sans-serif;background:rgba(255,255,255,.72)!important;color:#66707C}
  .leaflet-control-attribution a{color:#66707C}
  .leaflet-tile-pane{filter:saturate(.72) contrast(.96) brightness(1.04)}
  .me{width:26px;height:26px;position:relative}
  .me i{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:50%;background:rgba(255,179,0,.4);animation:pulse 2.2s ease-out infinite}
  .me b{position:absolute;left:5px;top:5px;width:16px;height:16px;border-radius:50%;background:#FFB300;border:3px solid #15181C;box-sizing:border-box;box-shadow:0 2px 6px rgba(0,0,0,.3)}
  @keyframes pulse{0%{transform:scale(.6);opacity:.95}100%{transform:scale(2.3);opacity:0}}
  @media (prefers-reduced-motion: reduce){.me i{animation:none;opacity:.5}}
  .pin{width:26px;height:26px;display:flex;align-items:center;justify-content:center;box-sizing:border-box;box-shadow:0 3px 8px rgba(0,0,0,.3);position:relative}
  .pk{border-radius:50%;background:#15181C;border:3px solid #fff}
  .pk span{width:8px;height:8px;border-radius:50%;background:#FFB300}
  .dp{border-radius:7px;background:#FFB300;border:3px solid #15181C}
  .dp span{width:8px;height:8px;border-radius:2px;background:#15181C}
  .lbl{position:absolute;left:50%;bottom:30px;transform:translateX(-50%);white-space:nowrap;background:#15181C;color:#fff;font:600 11px/1 -apple-system,Roboto,'Segoe UI',Tahoma,sans-serif;padding:6px 8px;border-radius:6px;box-shadow:0 2px 6px rgba(0,0,0,.25)}
  .trk{width:46px;height:46px;display:flex;align-items:center;justify-content:center;position:relative}
  .rot{transition:transform .7s linear;filter:drop-shadow(0 2px 3px rgba(0,0,0,.4));line-height:0}
  .trk em{position:absolute;right:2px;top:2px;width:15px;height:15px;border-radius:50%;background:#2457C5;color:#fff;font:700 9px/15px sans-serif;text-align:center;font-style:normal;border:1.5px solid #fff;box-sizing:content-box}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
(function(){
  function send(o){
    try{
      var s=JSON.stringify(o);
      if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(s);}
      else if(window.parent&&window.parent!==window){window.parent.postMessage(s,'*');}
    }catch(e){}
  }
  if(!window.L){send({type:'error',message:'Map library could not load. Check the internet connection.'});return;}

  var map=L.map('map',{zoomControl:false,zoomSnap:0.25,attributionControl:true}).setView([25.2048,55.2708],12);
  map.attributionControl.setPrefix(false);

  // OpenStreetMap's own tiles: free and key-less, but they insist on a Referer header
  // (the WebView sets one through baseUrl). For production traffic, point this URL at a paid
  // provider (MapTiler, Mapbox, Stadia...) and nothing else in the app changes.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);

  function truckSvg(fill,w){
    return '<svg width="'+w+'" height="'+Math.round(w*56/30)+'" viewBox="0 0 30 56" xmlns="http://www.w3.org/2000/svg">'
      +'<rect x="3" y="19" width="24" height="35" rx="3" fill="#15181C"/>'
      +'<rect x="6" y="22" width="18" height="29" rx="1.5" fill="'+fill+'"/>'
      +'<rect x="13.5" y="24" width="3" height="25" rx="1.5" fill="#15181C" opacity=".22"/>'
      +'<path d="M7 3h16a4 4 0 0 1 4 4v11H3V7a4 4 0 0 1 4-4z" fill="'+fill+'" stroke="#15181C" stroke-width="2"/>'
      +'<rect x="8" y="6.5" width="14" height="5" rx="1.6" fill="#15181C" opacity=".85"/>'
      +'<rect x="9" y="14" width="12" height="2.6" rx="1.3" fill="#fff"/>'
      +'</svg>';
  }
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}

  function iconFor(m){
    var label=m.label?'<div class="lbl">'+esc(m.label)+'</div>':'';
    if(m.kind==='me') return L.divIcon({className:'',html:'<div class="me"><i></i><b></b></div>',iconSize:[26,26],iconAnchor:[13,13]});
    if(m.kind==='pickup') return L.divIcon({className:'',html:'<div class="pin pk"><span></span>'+label+'</div>',iconSize:[26,26],iconAnchor:[13,13]});
    if(m.kind==='dropoff') return L.divIcon({className:'',html:'<div class="pin dp"><span></span>'+label+'</div>',iconSize:[26,26],iconAnchor:[13,13]});
    var bot=m.kind==='bot';
    var live=m.id==='truck'||m.id==='me'; // the truck being followed is drawn larger than the ones idling around
    return L.divIcon({className:'',html:'<div class="trk"><div class="rot" style="transform:rotate('+(m.heading||0)+'deg)">'+truckSvg(bot?'#8FB0F0':'#FFB300',live?22:16)+'</div>'+(bot?'<em>S</em>':'')+'</div>',iconSize:[46,46],iconAnchor:[23,23]});
  }
  var Z={me:300,pickup:400,dropoff:400,truck:360,bot:350};

  // Animation frames stop while the app is in the background. Nothing may depend on them to end up
  // in the right place, so we keep checking whether they run and skip the animations when they don't.
  var alive=true;
  function probe(){
    var ok=false;
    requestAnimationFrame(function(){ok=true;alive=true;});
    setTimeout(function(){if(!ok) alive=false;},250);
  }
  probe();
  setInterval(probe,2000);

  var M={};
  function glide(rec,lat,lng){
    var from=rec.marker.getLatLng();
    if(rec.raf) cancelAnimationFrame(rec.raf);
    if(rec.snap) clearTimeout(rec.snap);
    var jump=map.distance(from,[lat,lng]);
    if(!alive||jump<0.5||jump>3000){rec.marker.setLatLng([lat,lng]);return;}
    var t0=null,dur=1000;
    function step(now){
      if(t0===null) t0=now;
      var k=Math.min(1,(now-t0)/dur);
      rec.marker.setLatLng([from.lat+(lat-from.lat)*k,from.lng+(lng-from.lng)*k]);
      if(k<1) rec.raf=requestAnimationFrame(step);
    }
    rec.raf=requestAnimationFrame(step);
    // whatever happens to the animation, the marker is on its real position shortly after
    rec.snap=setTimeout(function(){ if(rec.raf) cancelAnimationFrame(rec.raf); rec.marker.setLatLng([lat,lng]); },dur+300);
  }
  function syncMarkers(list){
    var seen={};
    (list||[]).forEach(function(m){
      seen[m.id]=1;
      var sig=m.kind+'|'+(m.label||'');
      var rec=M[m.id];
      if(!rec||rec.sig!==sig){
        if(rec) map.removeLayer(rec.marker);
        rec=M[m.id]={sig:sig,marker:L.marker([m.lat,m.lng],{icon:iconFor(m),interactive:false,keyboard:false,zIndexOffset:m.id==='truck'?700:(Z[m.kind]||0)}).addTo(map)};
        return;
      }
      if(m.kind==='truck'||m.kind==='bot'||m.kind==='me') glide(rec,m.lat,m.lng); else rec.marker.setLatLng([m.lat,m.lng]);
      if(m.kind==='truck'||m.kind==='bot'){
        var el=rec.marker.getElement();
        var rot=el&&el.querySelector('.rot');
        if(rot){
          // turn the short way round
          var prev=rec.h==null?(m.heading||0):rec.h, next=m.heading||0;
          var d=((next-prev)%360+540)%360-180;
          rec.h=prev+d;
          rot.style.transform='rotate('+rec.h+'deg)';
        }
      }
    });
    Object.keys(M).forEach(function(id){ if(!seen[id]){ if(M[id].raf) cancelAnimationFrame(M[id].raf); if(M[id].snap) clearTimeout(M[id].snap); map.removeLayer(M[id].marker); delete M[id]; } });
  }

  var routeLayer=L.layerGroup().addTo(map);
  function syncRoutes(list){
    routeLayer.clearLayers();
    (list||[]).forEach(function(r){
      if(!r.coords||r.coords.length<2) return;
      L.polyline(r.coords,{color:'#fff',weight:9,opacity:.95,lineCap:'round',lineJoin:'round',interactive:false}).addTo(routeLayer);
      L.polyline(r.coords,{color:r.color||'#15181C',weight:5,opacity:1,lineCap:'round',lineJoin:'round',dashArray:r.dashed?'1 10':null,interactive:false}).addTo(routeLayer);
    });
  }

  // Leaflet silently drops a move that is requested while a zoom animation is still running, which
  // would leave the camera on the previous framing. The latest request is kept and applied afterwards.
  var waiting=null,settle=null,touched=false;
  map.getContainer().addEventListener('pointerdown',function(){touched=true;},true);
  function fit(c){
    var pts=(c.points||[]).map(function(p){return [p.lat,p.lng];});
    if(!pts.length) return;
    if(map._animatingZoom){waiting=c;return;}
    waiting=null;
    var box=L.latLngBounds(pts);
    var opt={paddingTopLeft:[36,(c.top||0)+36],paddingBottomRight:[36,(c.bottom||0)+36],maxZoom:c.maxZoom||16,animate:alive,duration:.6};
    map.invalidateSize({animate:false});
    map.fitBounds(box,opt);
    // An animation that gets interrupted (app sent to the background, a stalled frame) must not
    // leave the camera halfway: once it should be over, land on the framing without animating.
    clearTimeout(settle);
    touched=false;
    if(opt.animate) settle=setTimeout(function(){
      if(waiting||touched||map._animatingZoom) return;
      opt.animate=false;
      map.fitBounds(box,opt);
    },900);
  }
  map.on('zoomend',function(){ if(waiting){var c=waiting;waiting=null;setTimeout(function(){fit(c);},30);} });

  function handle(c){
    if(!c||!c.type) return;
    if(c.type==='markers') syncMarkers(c.markers);
    else if(c.type==='routes') syncRoutes(c.routes);
    else if(c.type==='fit') fit(c);
    else if(c.type==='ping') send({type:'ready'});
  }
  window.__mapCmd=handle;
  function onMsg(e){
    var d=e.data;
    if(typeof d==='string'){try{d=JSON.parse(d);}catch(_){return;}}
    handle(d);
  }
  window.addEventListener('message',onMsg);
  document.addEventListener('message',onMsg);

  var byUser=false;
  map.on('dragstart zoomstart',function(e){ if(e.type==='dragstart') byUser=true; });
  map.on('moveend',function(){var c=map.getCenter();send({type:'move',lat:c.lat,lng:c.lng,user:byUser});byUser=false;});
  map.on('click',function(e){send({type:'press',lat:e.latlng.lat,lng:e.latlng.lng});});
  window.addEventListener('resize',function(){map.invalidateSize();});

  send({type:'ready'});
})();
</script>
</body>
</html>`;
