import * as T from 'three'
import {OrbitControls} from './OrbitControls.js'
import {GLTFLoader} from './GLTFLoader.js'
import {HDRLoader} from './HDRLoader.js'
import {paint,decorate,mode,registerLights,updateDepth,depthPoint} from './light.js?v=6fcfa1d18ead'
import {registerSurface,reflect,reflectPanes,paneUniforms,clearReflections,configureLight,waterMaterial} from './basin.js?v=clear-frontage-1'
import {cameras} from './cameras.js?v=6fcfa1d18ead'
const $=s=>document.querySelector(s),canvas=$('canvas'),panel=$('main'),poses=$('#poses')
const scene=new T.Scene(),renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'})
const perspective=new T.PerspectiveCamera(45,1,.067,1600),parallel=new T.OrthographicCamera(-1,1,1,-1,.38,1600)
const query=new URLSearchParams(location.search),old=query.has('original')
let cam=perspective
let smooth=query.has('smooth')
$('#smooth').setAttribute('aria-pressed',String(smooth))
$('#smooth').onclick=()=>{
 smooth=!smooth
 $('#smooth').setAttribute('aria-pressed',String(smooth))
 resize()
}
const controls=new OrbitControls(cam,canvas)
controls.maxPolarAngle=Math.PI*.525;controls.minDistance=.28;controls.maxDistance=500;controls.zoomToCursor=false;controls.listenToKeyEvents(canvas)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false
const key=new T.DirectionalLight(0xfff1dd,2.5),fill=new T.HemisphereLight(0xc1dbff,0xffefd8,1)
scene.add(key,key.target,fill)
key.castShadow=true; key.shadow.mapSize.setScalar(4096);key.shadow.normalBias=.026;key.shadow.bias=-.000085
const tex={},mat={},water=[],omit=[]
const cube=new T.WebGLCubeRenderTarget(512,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
let probeDusk
const probe=new T.CubeCamera(.25,550,cube)
let dusk=false,loaded=false,frame=0,sky,active,model
const vec=([x,y,z])=>new T.Vector3(x,z,-y)
const frustum=new T.Frustum(),matrix=new T.Matrix4(),batches=[]
function paintStudy(whole=false){
 // Keep the near plane well in front of distant surfaces in aerial
 // views. At close range retain clearance for the 22 cm wheel stop.
 if(cam.isPerspectiveCamera){
   const near=Math.max(.14,Math.min(16,(cam.position.y-36)*.4))
   if(cam.near!==near){cam.near=near;cam.updateProjectionMatrix()}
 }
 if(!old){
   reflect(renderer,cam,whole)
   reflectPanes(renderer,cam,smooth)
   frustum.setFromProjectionMatrix(matrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
   for(const o of batches)o.layers.mask=frustum.intersectsBox(o.isInstancedMesh?o.boundingBox:o.geometry.boundingBox)?1:0
 }
 if(cam.isOrthographicCamera)scene.background=new T.Color(dusk?0x263546:0xafbbc1)
 paint(renderer,scene,cam,omit,smooth)
 for(const o of batches)o.layers.mask=1
 scene.background=sky
}
function draw(){if(!loaded||frame)return;frame=requestAnimationFrame(()=>{frame=0;paintStudy()})}
function resize(size){
 const w=panel.clientWidth,h=panel.clientHeight,aspect=w/h;if(!w||!h)return
 // One constant sample density per mode. Never swap geometry, shadows or
 // reflection maps as the wheel turns. The framing is in CSS pixels.
 const density=Math.min(devicePixelRatio,1.75,Math.sqrt(3000000/(w*h)))
 const ratio=smooth?Math.min(density,Math.max(.41,Math.sqrt(930000/(w*h)))):density
 renderer.setDrawingBufferSize(w,h,ratio)
 if(cam.isOrthographicCamera){
   let H=size||cam.top-cam.bottom
   Object.assign(cam,{left:-H*aspect*.5,right:H*aspect*.5,top:H*.5,bottom:-H*.5})
   controls.minZoom=H/530;controls.maxZoom=H/.17
 }else{cam.aspect=aspect;cam.fov=fov(aspect)}
 cam.updateProjectionMatrix();draw()
}
new ResizeObserver(()=>resize()).observe(panel)
function weather(){
 mode(dusk);const q=active[0]
 const dir=dusk?[-83,28,-11]:[-68,68,-42]
 let size=['overview','plan','dock'].includes(q)?136:Math.min(90,Math.max(24,vec(active[2]).distanceTo(vec(active[3]))*.9))
 key.target.position.copy(controls.target);key.position.copy(controls.target).add(new T.Vector3(...dir).normalize().multiplyScalar(205))
 Object.assign(key.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:5,far:470});key.shadow.camera.updateProjectionMatrix();renderer.shadowMap.needsUpdate=true
 key.intensity=dusk?.22:2.02;fill.intensity=dusk?.56:.87
 key.color.set(dusk?0xd4dcff:0xfff0d6);scene.backgroundIntensity=dusk?.12:.68;scene.backgroundRotation.y=dusk?-1.53:0;scene.environmentIntensity=dusk?.155:.61
 renderer.toneMappingExposure=dusk?.94:1.04
 scene.fog=dusk?new T.FogExp2(0x526884,.00118):null
 for(const [k,m] of Object.entries(mat)){
    if(k==='indoor'||k==='lamp')m.emissiveIntensity=dusk?(k==='lamp'?4.4:1.63):k==='lamp'?.19:.31
    if(k==='glass'){m.emissive.set(dusk?0xffd393:0x000000);m.emissiveIntensity=dusk?1.16:0;m.opacity=dusk?.91:.827}
    if(k==='clear'){m.emissive.set(dusk?0xffdcd0:0x000000);m.emissiveIntensity=dusk?.23:0}
 }
 if(loaded&&!old){
   configureLight(scene,key,fill)
   // One probe was moved to the selected camera's neighbourhood and reused
   // for every pane. It could show an unrelated facade through a rear wall.
   // Capture distant light only, once per lighting state.
   if(probeDusk!==dusk){
      const skyOnly=new T.Scene()
      skyOnly.background=scene.background
      skyOnly.backgroundIntensity=scene.backgroundIntensity
      skyOnly.backgroundRotation.copy(scene.backgroundRotation)
      probe.update(renderer,skyOnly)
      probeDusk=dusk
   }
 }
 $('#light').textContent=dusk?'Daylight':'Dusk';$('#light').setAttribute('aria-pressed',String(dusk));draw()
}
function go(id){
 active=cameras.find(x=>x[0]===id)||cameras[0];poses.value=active[0]
 anchor=null
 if(active[0]==='plan')projection.value='plan'
 else if(projection.value==='plan')projection.value='perspective'
 cam=perspective;cam.position.copy(vec(active[2]));controls.target.copy(vec(active[3]))
 controls.enableRotate=true;controls.object=cam;controls.update();resize()
 if(projection.value!=='perspective')switchProjection(projection.value)
 weather()
}
function full(){document.body.classList.toggle('full');resize()}
const groups=[
 ["Around the docks","dock overview plan riverbend shore"],
 ["Devon House · entrance","turn approach front door letters eastletters students north upper return"],
 ["Devon House · river","river riverday riverwest wall ladder drum courtwide court cafe chairs stone link"],
 ["Devon House · roofs","aerial back annex third ridges ridgeriver roof garden westroof sliders devonplan"],
 ["Cycle courtyard","cycle cyclecourt courtyard east birch wicket racks cycles"],
 ["Presidents Quay House","presidents eastbank rooftop returns"],
 ["Tower Walk","mews towerrise porch terrace eastwalk garage roofs towers map quayseat"],
 ["Haven Building","harbour haven office reception havenstair lockstairs stairs eaststair eastgate inset"],
 ["Dockmaster’s House","toll parterre southgarden gatefront apron sphere"],
 ["Timepiece and cannon","timepiece hours pin dial cannon"],
 ["The lock","lock swing stations crossing gateworks coping weststeps"],
 ["Lifting bridge","gantry levers rail hinge bearing grate lockroad bends hatched"],
 ["Galeón Andalucía · hull","galeon quarter transit port stern sternview transom balcony fanal scroll bulwark"],
 ["Andalucía · decks and access","boarding afloat berth pontoon spring lifebuoy aboard cabin pinrail mast"],
 ["Andalucía · rig","foremast sailing tackle sprit boom channel crows shroud purchases canvas yardarm colours"],
 ["Marina and East Dock","boats tenders gangway moorings launch eastdock barge bargefront jetty"],
 ["The Dickens Inn","inn innfront plantings bench blooms gallery arch eastarcade"],
 ["Marble Quay","square quay westquay canopy ramp plaza lane landing anchor"]
]
for(const [name,items] of groups){
 const group=document.createElement('optgroup')
 group.label=name
 for(const id of items.split(' '))group.append(new Option(cameras.find(c=>c[0]===id)[1],id))
 poses.append(group)
}
poses.onchange=()=>{location.hash=poses.value}
window.onhashchange=()=>go(location.hash.slice(1)||'turn')
$('#light').onclick=()=>{dusk=!dusk;weather()};$('#reset').onclick=()=>go(poses.value);$('#full').onclick=$('#back').onclick=full
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('full'))full()})
controls.addEventListener('change',draw)
const projection=$('#projection')
let anchor,stamp=0,lastDirection=new T.Vector3(.1,.45,1).normalize()
function height(){
 return cam.isPerspectiveCamera?2*Math.tan(T.MathUtils.degToRad(cam.fov*.5))*cam.position.distanceTo(controls.target):(cam.top-cam.bottom)/cam.zoom
}
function fov(aspect){return T.MathUtils.radToDeg(2*Math.atan(Math.tan((active?.[4]||45)*Math.PI/360)*Math.max(1,1.29/aspect)))}
function switchProjection(next){
 const size=height(),aspect=panel.clientWidth/panel.clientHeight
 const direction=cam.position.clone().sub(controls.target).normalize()
 if(controls.enableRotate&&Math.abs(direction.y)<.999999)lastDirection.copy(direction)
 const ortho=next!=='perspective'
 cam=ortho?parallel:perspective;controls.object=cam
 controls.enableRotate=next!=='plan'
 if(ortho)cam.zoom=1
 const offset=next==='plan'?new T.Vector3(0,1,.00001):lastDirection
 const distance=ortho?300:Math.max(.28,Math.min(500,size/(2*Math.tan(T.MathUtils.degToRad(fov(aspect)*.5)))))
 cam.position.copy(controls.target).addScaledVector(offset,distance)
 controls.update();anchor=null;resize(size)
}
projection.onchange=()=>switchProjection(projection.value)
function pointAt(e){
 const r=canvas.getBoundingClientRect()
 const x=(e.clientX-r.left)/r.width,y=1-(e.clientY-r.top)/r.height
 // Smooth mode draws the full-resolution geometry into a solid depth map
 // only when a new gesture needs an exact surface, not on every frame.
 if(smooth)updateDepth(renderer,scene,cam,omit)
 const hit=depthPoint(renderer,cam,x,y)
 // The water is absent from the contact-depth pass.
 const ray=new T.Raycaster()
 ray.setFromCamera(new T.Vector2(x*2-1,y*2-1),cam)
 const surface=ray.intersectObjects(water,false)[0]
 if(surface&&(!hit||surface.distance<hit.distanceTo(ray.ray.origin)))return surface.point
 if(hit&&hit.distanceTo(ray.ray.origin)<650)return hit
}
canvas.addEventListener('wheel',e=>{
 if(!loaded||!e.deltaY)return
 e.preventDefault();e.stopImmediatePropagation()
 const time=performance.now()
 if(!anchor||time-stamp>285||Math.hypot(e.clientX-anchor.x,e.clientY-anchor.y)>9){
    anchor={x:e.clientX,y:e.clientY,point:pointAt(e)||controls.target.clone()}
 }
 stamp=time
 const pixels=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?panel.clientHeight:1)
 let ratio=Math.exp(T.MathUtils.clamp(pixels*(e.ctrlKey?.007:.00123),-.48,.48))
 const focus=anchor.point,range=cam.position.distanceTo(controls.target)
 if(cam.isOrthographicCamera){
   let zoom=T.MathUtils.clamp(cam.zoom/ratio,controls.minZoom,controls.maxZoom)
   ratio=cam.zoom/zoom
   const delta=focus.clone().sub(controls.target),axis=cam.getWorldDirection(new T.Vector3())
   const depth=delta.dot(axis)
   delta.addScaledVector(axis,-depth).multiplyScalar(1-ratio)
   if(ratio<1)delta.addScaledVector(axis,depth*(1-ratio**3))
   cam.position.add(delta);controls.target.add(delta)
   cam.zoom=zoom;cam.updateProjectionMatrix()
 }else{
   const d=cam.getWorldDirection(new T.Vector3()),depth=focus.clone().sub(cam.position).dot(d)
   if(depth<=.05)return
   ratio=Math.max(.22/depth,Math.min(500/Math.max(depth,range),ratio))
   cam.position.lerp(focus,1-ratio)
   // Change pivot depth along the view axis. This leaves screen coordinates
   // invariant while moving the orbit centre to the picked building.
   const pivot=ratio<1?T.MathUtils.lerp(range,depth,1-Math.pow(ratio,3)):range
   controls.target.copy(cam.position).addScaledVector(d,Math.max(.28,Math.min(500,pivot*ratio)))
 }
 controls.update();draw()
},{capture:true,passive:false})
canvas.addEventListener('pointerdown',()=>{anchor=null})
canvas.ondblclick=e=>{
 const p=pointAt(e)
 if(!p)return
 if(cam.isOrthographicCamera)cam.position.add(p.clone().sub(controls.target))
 controls.target.copy(p);controls.update();anchor=null;draw()
}
async function material(k,p){
 const m=mat[k]=new T.MeshStandardMaterial({name:k,side:T.DoubleSide,roughness:.8})
 m.vertexColors=!!p.vertexColors
 m.color.fromArray(p.color)
 if(p.assets.Diffuse){
    const [diff,norm,rough]=await Promise.all(['Diffuse','nor_gl','Rough'].map(ch=>{
        let url=p.assets[ch];return tex[url]??=new T.TextureLoader().loadAsync(url).then(x=>{x.wrapS=x.wrapT=T.RepeatWrapping;x.anisotropy=8;if(ch==='Diffuse')x.colorSpace=T.SRGBColorSpace;return x})
    }))
    m.color.fromArray(p.tint);m.map=diff;m.normalMap=norm;m.normalScale.setScalar(p.strength);m.roughnessMap=rough;m.roughness=.96
 }
 if(p.art){
    m.map=await new T.TextureLoader().loadAsync(p.art);m.map.flipY=true;m.map.anisotropy=8
    m.map.colorSpace=T.SRGBColorSpace;m.color.setScalar(.925);m.roughness=.78
 }
 if(['running','tarred','ratline','mooring','warp','binder'].includes(k)){
    m.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        float theta=18.8495559*vMapUv.x;
        float weight=1.-smoothstep(.6,3.8,fwidth(theta));
        float spiral=cos(theta)*.5+.5;
        float fibre=cos(11.*theta+31.*vMapUv.y)*.5+.5;
        diffuseColor.rgb*=mix(.86,.62+.38*pow(spiral,.38),weight);
        diffuseColor.rgb*=1.-.13*fibre*(1.-smoothstep(.04,.5,fwidth(theta)));
        vec3 tangent=normalize(tbn[0]);
        normal=normalize(normal+tangent*weight*sin(theta)*.41);`)
    }
 }
 if(k==='sail'||['andaluz','ensign','courtesy'].includes(k)){
    const cloth=k==='sail'
    m.customProgramCacheKey=()=>cloth?'wovenSail':'wovenFlag'
    m.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec2 twill=vMapUv*vec2(${cloth?'103.,81.':'1251.,885.'});
        vec2 weights=1.-smoothstep(vec2(.12),vec2(.56),fwidth(twill));
        vec2 thread=weights*sin(twill*6.283);
        diffuseColor.rgb*=.918+dot(thread,vec2(.059,.048));
        ${cloth?`
        float t=vMapUv.y*25.13274;
        float valley=t+.692*sin(t*.2+vMapUv.x*.33)+.46*sin(.84*vMapUv.x)*sin(t*.1);
        float ao=mix(1., .581+.407*smoothstep(-1.,.475,sin(valley+.832*sin(13.577*vMapUv.x+1.31*t))),1.-smoothstep(.45,3.25,fwidth(t)));
        diffuseColor.rgb*=ao*(.895+.094*cos(vMapUv.x*1.446+valley*.3));`:`
        float dist=min(min(vMapUv.x,1.-vMapUv.x),min(vMapUv.y,1.-vMapUv.y)*.692);
        diffuseColor.rgb*=.83+.13*smoothstep(.004,.008,dist)+.031*cos(vMapUv.y*761.)*weights.y;`}
      `)
    }
 }
 if(k==='orb'){m.roughness=.216;m.metalness=.59}
 if(['shank','stud','washer','bevel','blackchain'].includes(k)){m.roughness=k==='washer'?.331:.409;m.metalness=k==='blackchain'?.52:.627}
 if(k==='net'){
    m.transparent=true;m.opacity=.81;m.depthWrite=false
    m.onBeforeCompile=s=>{
     s.vertexShader='varying vec3 meshPoint;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nmeshPoint=position;')
     s.fragmentShader='varying vec3 meshPoint;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
       vec2 coord=vec2(meshPoint.x+meshPoint.z*.73,meshPoint.y)*vec2(17.,22.);
       vec2 d=abs(fract(coord)-.5);vec2 aa=max(fwidth(coord),.01);
       vec2 dnet=mix(1.-smoothstep(.03-aa*.5,.03+aa*.5,d),vec2(.092),clamp(aa-.3,0.,1.));
       diffuseColor.a*=min(1.,dnet.x+dnet.y);
       #include <opaque_fragment>`)
    }
 }
 if(k.startsWith('spray')){
    m.color.setRGB(...(k==='sprayPlum'?[.42,.175,.33]:k==='sprayIvory'?[1.37,.98,1.74]:k==='spraySun'?[1.13,1.09,.74]:k==='sprayShade'?[.43,.62,.65]:[.77,.87,.75]));m.map=await (tex.sprays??=new T.TextureLoader().loadAsync('sprays.webp'))
    m.map.colorSpace=T.SRGBColorSpace;m.alphaTest=.34;m.alphaToCoverage=false;m.roughness=.86
    m.onBeforeCompile=s=>{
       s.fragmentShader=s.fragmentShader.replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
          diffuseColor.rgb/=max(.39,pow(diffuseColor.a,1.15));
          diffuseColor.rgb*=1.02+.09*sin(11.*vMapUv.y);`).replace('#include <opaque_fragment>',`outgoingLight+=diffuseColor.rgb*min(ambientLightColor.g+.13,.25);
          #include <opaque_fragment>`)
    }
 }
 if(k==='slate'||k==='clay'){
    m.onBeforeCompile=s=>{
       for(const name of ['map_fragment','normal_fragment_maps','roughnessmap_fragment','metalnessmap_fragment']){
          const code=T.ShaderChunk[name].replace(/texture2D\( (\w+), (v\w+Uv) \)/g,(_,sam,uv)=>'textureGrad('+sam+',course('+uv+'),dFdx('+uv+'),dFdy('+uv+'))')
          s.fragmentShader=s.fragmentShader.replace('#include <'+name+'>',code)
       }
       s.fragmentShader='vec2 course(vec2 uv){return vec2(uv.x,.002+.93164*fract(uv.y/.93164));}\n'+s.fragmentShader
    }
 }
 if(['iron','letter','brass','zinc','lead','vent'].includes(k)){m.metalness=k==='iron'?.42:.69;m.roughness=.37}
 if(k==='letter'){m.emissive.set(0xe9ba72);m.emissiveIntensity=.112}
 if(['lamp','indoor'].includes(k))m.emissive.copy(m.color)
 if(k==='glass'||k==='clear'){
    m.transparent=true;m.opacity=k==='glass'?.827:.54;m.depthWrite=false;m.forceSinglePass=true;m.roughness=.25;m.metalness=.067;m.envMapIntensity=.81
    m.color.set(k==='glass'?0x58707b:0x728493)
    // Fresnel-weighted sky reflection on the outer face and low-angle visibility of the recess.
    m.onBeforeCompile=s=>{s.uniforms.probeTex={value:cube.texture};Object.assign(s.uniforms,paneUniforms);
       s.vertexShader='varying vec3 glassXYZ; varying vec2 windowSeed;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nglassXYZ=position;windowSeed=uv;')
       s.fragmentShader='varying vec3 glassXYZ; varying vec2 windowSeed; uniform samplerCube probeTex; uniform vec2 paneBlend; uniform sampler2D paneImage0,paneImage1; uniform vec4 panePlane0,panePlane1; uniform mat4 paneProjection0,paneProjection1;\n'+s.fragmentShader.replace('#include <opaque_fragment>',`
       vec3 eye=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
       vec3 refl=reflect(-eye,normal);
       vec3 wr=inverseTransformDirection(refl,viewMatrix);
       float F=pow(1.-abs(dot(eye,normal)),3.);
       float high=smoothstep(-.12,.2,wr.y);
       vec3 incident=textureLod(probeTex,wr,2.25).rgb;
       vec4 pos=vec4(glassXYZ,1.);
       vec3 face=inverseTransformDirection(normal,viewMatrix);
       float localWeight=0.;
       if(abs(dot(pos,panePlane0))<.075&&abs(dot(face,panePlane0.xyz))>.9999){
          vec4 clip=paneProjection0*pos;
          localWeight=paneBlend[0];
          incident=mix(incident,texture2D(paneImage0,.5+.5*clip.xy/clip.w).rgb,localWeight);
       }else if(abs(dot(pos,panePlane1))<.075&&abs(dot(face,panePlane1.xyz))>.9999){
          vec4 clip=paneProjection1*pos;
          localWeight=paneBlend[1];
          incident=mix(incident,texture2D(paneImage1,.5+.5*clip.xy/clip.w).rgb,localWeight);
       }
       float u=.9294766*(glassXYZ.x-1.)+.3688811*(glassXYZ.z+1.5);
       float v=.3688811*(glassXYZ.x-1.)-.9294766*(glassXYZ.z+1.5);
       bool lit=totalEmissiveRadiance.r>.2;
       float exposure=lit?windowSeed.x:.34+.12*windowSeed.y;
       if(lit){
         float vertical=fract((glassXYZ.y-1.35)/4.04);
         exposure*=.81-.173*cos(6.283*(vertical-.145))+.046*cos(1.17*u);
       }
       vec3 tint=mix(vec3(1.,.83,.64),vec3(.86,1.06,1.32),windowSeed.y);
       outgoingLight=mix(outgoingLight*exposure*tint,incident*vec3(.72,.84,.93),(lit?.155:.28)+localWeight*(lit?.12:.22)+.30*F);
       diffuseColor.a=min(.978,diffuseColor.a+.125*F+.054*high);
       #include <opaque_fragment>`)}
 }
 if(k==='dock'||k==='chamber'||k==='river')waterMaterial(m,k)
 if(['slate','clay','innRoof','roof','lead','roofwalk','roofdry','roofwear','devonCourses'].includes(k)){
    m.roughness=.94;m.roughnessMap=null;m.metalness=0;m.envMapIntensity=.30
 }
 if(k==='bowlWater'){m.roughness=.19;m.metalness=.138;m.envMapIntensity=.91}
 decorate(m,k);return m
}
async function loadModel(){
 const loader=new GLTFLoader()
 if(old)return loader.loadAsync('original.glb')
 const parts=await Promise.all([1,2,3,4].map(async number=>{
    const response=await fetch('london-'+number+'.bin?v=6fcfa1d18ead')
    if(!response.ok)throw new Error('Could not load model part '+number)
    return response.blob()
 }))
 return loader.parseAsync(await new Blob(parts).arrayBuffer(),'./')
}

async function start(){
 if(query.has('clean'))document.body.classList.add('full')
 if(query.has('clean'))$('#back').style.display='none'
 registerLights(await (await fetch('lamps.json?v=6fcfa1d18ead')).json())
 const pal=await (await fetch('palette.json?v=6fcfa1d18ead')).json()
 const [asset,hdr]=await Promise.all([loadModel(),new HDRLoader().loadAsync('kloppenheim_06_puresky_1k.hdr'),old?null:Promise.all(Object.entries(pal).map(([k,p])=>material(k,p)))])
 sky=hdr;sky.mapping=T.EquirectangularReflectionMapping;scene.background=scene.environment=sky;scene.backgroundBlurriness=.035
 model=asset.scene
 if(old)model.position.set(-523.074462890625,0,-47.832736969)
 model.traverse(o=>{if(!o.isMesh)return
    let k=o.material.name
    if(!old){o.geometry.computeBoundingBox();correctFrontage(o,k);o.material=mat[k];batches.push(o)}
    if(k.startsWith('spray')||['net','chamber','dock','clear','glass','river'].includes(k))omit.push(o)
    o.receiveShadow=true;o.castShadow=!['net','glass','clear','river','chamber','dock'].includes(k)
    if(k==='river'||k==='chamber'||k==='dock')water.push(o)
 })
 if(!old)plantFrontage(model)
 scene.add(model);model.updateMatrixWorld(true)
 if(!old)model.traverse(o=>{
    // All vertex transforms here are static. Reuse the world matrix across
    // the colour, depth and environment passes.
    o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false
    if(o.isMesh)registerSurface(o)
 })
 loaded=true;go(location.hash.slice(1)||'turn');paintStudy()
 $('#load').hidden=true
 window.study={go,get cam(){return cam},scene,renderer,controls,weather,light(b){if(dusk!==b){dusk=b;weather()}},get active(){return active},cameras}
 if(query.has('inspect'))study.inspect={paintStudy,depthPoint,pointAt,height,clearReflections,glassCube:cube,paneUniforms}
}
start().catch(e=>{$('#load').textContent='Could not open this study. '+e.message;console.error(e)})

// Local coordinates of the definitive Tower Walk frontage (east, up, south).
// Corrections run once before registration with the reflection and shadow passes.
function correctFrontage(mesh,k){
 const g=mesh.geometry,p=g.attributes.position,b=g.boundingBox
 if(!b||b.min.x>4||b.max.x< -22||b.min.z> -38||b.max.z< -47||b.min.y>3.4)return
 const foliage=/^spray/.test(k)
 if(!foliage&&!['soil','iron','white','stone','painted'].includes(k))return
 if(foliage&&b.min.x< -15&&g.index){
  // The isolated fourteen-shrub row ran through the bench, lamp and bollard.
  const a=g.index.array,keep=[]
  for(let j=0;j<a.length;j+=3){
   const i=a[j],x=p.getX(i),y=-p.getZ(i)
   if(x> -21.3&&x< -15.1&&y>39&&y<42.2&&p.getY(i)<2.95)continue
   keep.push(a[j],a[j+1],a[j+2])
  }
  if(keep.length<a.length)g.setIndex(keep)
 }
 let changed=false
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=-p.getZ(i),h=p.getY(i)
  if(x< -8.75||x>=2.75||h>3.31||y<40.24||y>46.19)continue
  if(k==='stone'&&Math.abs(h-1.409)<.001||k==='painted'&&h<1.48||k==='iron'&&h<1.46&&x< -8.35)continue
  const wall=45.35-.0846*x,d=wall-y
  if(d<=0||d>5.05)continue
  // Taper the bed, including its boundary rail, to the bend in the street.
  const inset=Math.max(0,2.75-x)*.352
  const y2=y+inset*Math.min(1,d/4.47)
  p.setZ(i,-y2)
  const rgb=g.attributes.color
  const leafCore=k==='painted'&&rgb&&rgb.getY(i)>1.15*rgb.getX(i)&&rgb.getY(i)>1.2*rgb.getZ(i)
  if(foliage||leafCore){
   const variety=.72+.11*Math.sin(x*2.7)+.056*Math.sin(x*5.9+y)
   p.setY(i,1.39+(h-1.39)*variety)
  }
  changed=true
 }
 if(changed){p.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere()}
}

// Match the full-detail quay tree at (9.10,42.25), including all its timber
// and alpha-tested leaf layers. Instance it in the bed behind the railings.
// The positions and crown sizes are estimates, in model metres.
function plantFrontage(root){
 const trees=[
  [-3.57,44.26, .39,.60, .18],
  [ .08,43.49, .55,.86, 2.83],
  [4.52,42.68, .63,.77, 4.53],
  // Return along the bend to the east end of the white building.
  [13.36, 40.89, 0.64, 0.83, 1.43],
  [17.24, 39.14, 0.54, 0.71, 5.52],
  [20.92, 36.73, 0.66, 0.9, 3.48],
  [24.57, 34.02, 0.59, 0.79, 0.73],
  [28.02, 31.46, 0.49, 0.65, 2.34]
 ]
 const groups=new Map(),origin=new T.Vector3(9.1,1.33,-42.25)
 const region=new T.Box3(new T.Vector3(5.35,1,-46),new T.Vector3(12.85,9.5,-38.5))
 root.traverse(o=>{
  if(!o.isMesh)return
  const k=o.material.name,g=o.geometry
  if(!['bark','spray','sprayShade','spraySun'].includes(k)||!g.index||!g.boundingBox.intersectsBox(region))return
  const {position:p,normal:n,uv}=g.attributes,a=g.index.array
  if(!groups.has(k))groups.set(k,{positions:[],normals:[],uvs:[],indices:[]})
  const dst=groups.get(k),remap=new Map()
  for(let i=0;i<a.length;i+=3){
   const u=a[i],v=a[i+1],w=a[i+2]
   const h=(p.getY(u)+p.getY(v)+p.getY(w))/3
   if(h<(k==='bark'?1:3.25)||h>9.5)continue
   if(Math.abs(p.getX(u)+p.getX(v)+p.getX(w)-27.3)>11.25||
      Math.abs(p.getZ(u)+p.getZ(v)+p.getZ(w)+126.75)>11.25)continue
   for(let j=i;j<i+3;j++){
    const id=a[j]
    if(!remap.has(id)){
     remap.set(id,dst.positions.length/3)
     dst.positions.push(p.getX(id)-origin.x,p.getY(id)-origin.y,p.getZ(id)-origin.z)
     dst.normals.push(n.getX(id),n.getY(id),n.getZ(id))
     if(uv)dst.uvs.push(uv.getX(id),uv.getY(id))
    }
    dst.indices.push(remap.get(id))
   }
  }
 })
 for(const [k,d] of groups){
  if(!d.indices.length)continue
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(d.positions,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(d.normals,3))
  if(d.uvs.length)g.setAttribute('uv',new T.Float32BufferAttribute(d.uvs,2))
  g.setIndex(d.indices)
  const row=new T.InstancedMesh(g,mat[k],trees.length)
  row.name='Devon frontage '+k
  trees.forEach(([x,y,width,height,angle],i)=>{
   const m=new T.Matrix4().makeRotationY(angle).scale(new T.Vector3(width,height,width))
   row.setMatrixAt(i,m.setPosition(x,1.39,-y))
  })
  row.computeBoundingBox()
  row.computeBoundingSphere()
  row.receiveShadow=row.castShadow=true
  if(k!=='bark')omit.push(row)
  batches.push(row)
  root.add(row)
 }
}
