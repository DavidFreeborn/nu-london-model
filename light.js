// Local screen-space contact shade. Only the solid depth participates.
// The environment probe is also drawn here with contact shading disabled.
import * as T from 'three'
const depth=new T.DepthTexture(1,1,T.UnsignedIntType)
const prepass=new T.WebGLRenderTarget(1,1,{depthTexture:depth,minFilter:T.NearestFilter,magFilter:T.NearestFilter})
const mask=new T.MeshBasicMaterial({side:T.DoubleSide,colorWrite:false})
const size=new T.Vector2(),lens=new T.Vector2()
const clipNear={value:.07}
const contact={value:false},evening={value:false}
// Each 4 m cell stores its nearest fittings. The light is calculated in world
// coordinates, so panning does not move the reflection or the pool on the path.
const lamps={value:null}
export function registerLights(list){
 const buf=new Float32Array(64*64*8*4)
 for(let j=0;j<64;j++)for(let i=0;i<64;i++){
    let x=(i-31.5)*4,z=(j-31.5)*4-32
    const delta=p=>(p[0]-x)**2+(p[2]-z)**2
    const nearest=list.filter(p=>delta(p)<152).sort((a,b)=>delta(a)-delta(b)).slice(0,8)
    nearest.forEach((p,q)=>buf.set(p,4*((j*64+i)*8+q)))
 }
 lamps.value=new T.DataTexture(buf,512,64,T.RGBAFormat,T.FloatType)
 lamps.value.needsUpdate=true
}
export function mode(isDusk){evening.value=isDusk}
export function decorate(m,k){
 const old=m.onBeforeCompile,prev=m.customProgramCacheKey()
 const solid=!k.startsWith('spray')&&!['spray','dock','chamber','river','glass','clear','lamp','indoor'].includes(k)
 const quay=['seawall','quay','piles','algae'].includes(k)
 const paintedBridge=['oxide','patched','oss'].includes(k)
 const gate=['forge','gridiron','lockface','verdigris','wetGranite','rubbedSteel','fairlead','galv'].includes(k)
 const masonry=quay||gate||paintedBridge||['wales','carvel','oiled','flag','paviors','granite','setted','pontoon','aggregate','decking','lanes','innRoof','fanGranite','fanOchre'].includes(k)||['brick','redbrick','quaystock','cream','stone','quay','corten','algae','render','street','setts','paving','roof','clay','slate','grit'].includes(k)
 m.customProgramCacheKey=()=>prev+':skd:'+solid+':'+masonry+':'+quay+':'+paintedBridge+':'+gate
 m.onBeforeCompile=function(s,r){
    old.call(this,s,r)
    if(!solid)return
    Object.assign(s.uniforms,{zBuffer:{value:depth},resolution:{value:size},lens:{value:lens},clipNear,lamps,contact,evening})
    s.vertexShader='varying vec3 survey;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nsurvey=position;')
    s.fragmentShader=`varying vec3 survey;
uniform sampler2D zBuffer,lamps;
uniform vec2 resolution,lens;
uniform bool contact,evening;
uniform float clipNear;
float rnd(vec2 p){return fract(52.982*fract(.06711056*p.x+.00583715*p.y));}
float valueNoise(vec2 p){
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(rnd(i),rnd(i+vec2(1,0)),f.x),mix(rnd(i+vec2(0,1)),rnd(i+1.),f.x),f.y);
}
float contactShade(vec3 n,vec3 p){
    vec2 q=gl_FragCoord.xy,dir=vec2(cos(6.283*rnd(floor(q*.5))),sin(6.283*rnd(floor(q*.5))));
    float radius=min(58.,.68*lens.y*resolution.y/(isOrthographic?1.:max(.2,-p.z)));
    if(radius<1.25)return 1.;
    float acc=0.;
    for(int j=0;j<10;j++){
        float s=(float(j)+.5)/10.;
        vec2 st=(q+dir*(1.+radius*s*s))/resolution;
        float d=texture2D(zBuffer,st).x;
        float z=isOrthographic?mix(clipNear,1600.,d):clipNear/(1.-d*(1.-clipNear/1600.));
        vec3 samplePos=vec3((st*2.-1.)/lens*(isOrthographic?1.:z),-z);
        vec3 delta=samplePos-p;
        float l=length(delta);
        acc+=max(0.,dot(delta,n)/(l+.0001)-.088-.002/(l+.005))*(1.-smoothstep(.24,1.33,l));
        dir=mat2(-.7374,.6755,-.6755,-.7374)*dir;
    }
    return 1.-min(.65,acc*.2016)*smoothstep(1.25,4.,radius);
}
`+s.fragmentShader.replace('#include <opaque_fragment>',`
    if(contact)outgoingLight*=contactShade(nonPerturbedNormal,-vViewPosition);
    ${masonry?`
      vec2 site=survey.xz+survey.y*vec2(.452,-.79);
      float patina=(valueNoise(site*.42)-.5)*.21+(valueNoise(site*2.35)-.5)*.14+(valueNoise(site*18.)-.5)*.066;
      outgoingLight*=1.+patina;
      ${gate?`
        vec2 vertical=survey.xz*vec2(9.425,13.73)+survey.y*vec2(.623,1.24);
        float oxide=.35*valueNoise(vertical)+.27*valueNoise(site*4.6)+.23*valueNoise(site*17.)+.15*valueNoise(site*137.);
        float weed=(1.-smoothstep(-.896,.32,survey.y+.975*(oxide-.5)))*(.66+.32*valueNoise(site*31.));
        outgoingLight=mix(outgoingLight,outgoingLight*vec3(.56,.718,.459)+vec3(.0041,.0083,.0025),weed);
        outgoingLight*=mix(vec3(1.17),vec3(.58,.38,.22),smoothstep(.576,.807,oxide));
      `:''}
      ${paintedBridge?`
        vec2 streakSite=survey.xz*vec2(8.,6.)+survey.y*vec2(.141,.486);
        float ironOxide=.44*valueNoise(streakSite)+.36*valueNoise(site*21.)+.2*valueNoise(site*91.);
        float fleck=smoothstep(.712,.798,ironOxide)*(1.-smoothstep(.01,.11,length(fwidth(site))));
        outgoingLight*=mix(vec3(.978,.991,.966),vec3(.32,.59,.51),fleck);
        outgoingLight*=1.-.18*smoothstep(.52,.73,ironOxide);
      `:''}
      ${quay?`
        vec2 course=survey.xz+survey.y*vec2(.048,.059);
        float seepage=.52*valueNoise(course*2.91)+.31*valueNoise(course*13.91)+.17*valueNoise(site*45.3);
        float line=survey.y+1.35-(seepage-.52)*1.15;
        float green=1.-smoothstep(-.41,.44,line);
        float grime=(1.-smoothstep(-.14,1.42,line))*(.315+.49*seepage);
        outgoingLight*=mix(vec3(1.),vec3(.46,.47,.44),grime);
        outgoingLight=mix(outgoingLight,outgoingLight*vec3(.34,.83,.38)+vec3(.007,.017,.006)*seepage,green);
        outgoingLight*=.595+.69*seepage;
      `:''}
    `:''}
    ${k==='gategrit'?`
      // Fine mineral aggregate, faded tyre tracks and a softer surface at distance.
      vec2 road=survey.xz;
      float grain=(valueNoise(road*101.)-.5)*.45*(1.-smoothstep(.32,1.55,length(fwidth(road))*101.));
      float mottling=(valueNoise(road*11.)-.5)*.19+(valueNoise(road*.81)-.5)*.14;
      outgoingLight*=1.+grain+mottling;
    `:''}
    ${['roofwalk','roofdry','roofwear'].includes(k)?`
      vec2 roofXY=survey.xz;
      float seams=valueNoise(roofXY*vec2(.57,3.1));
      float staining=.38*valueNoise(roofXY*.47)+.37*valueNoise(roofXY*3.82)+.25*seams;
      outgoingLight*=mix(vec3(.70,.65,.61),vec3(1.14,1.10,1.06),smoothstep(.18,.9,staining));
    `:''}
    if(evening){
      vec3 N=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
      float spill=0.;
      ivec2 cell=ivec2(clamp(floor((survey.xz+vec2(128.,160.))*.25),0.,63.));
      for(int i=0;i<8;i++){
        vec4 fixture=texelFetch(lamps,ivec2(cell.x*8+i,cell.y),0);
        if(fixture.w<.01)break;
        vec3 ray=fixture.xyz-survey;
        float rr=dot(ray,ray);
        float d=max(dot(N,ray)*inversesqrt(.002+rr),0.);
        float cone=fixture.w>15.?smoothstep(-.3,1.68,ray.y):1.;
        spill+=fixture.w*cone*(.11+.89*d)*(1.-smoothstep(24.,72.,rr))/(.48+rr);
      }
      vec2 localP=vec2(.9294766*(survey.x-1.)+.3688811*(survey.z+1.5),.3688811*(survey.x-1.)-.9294766*(survey.z+1.5));
      // Lenses at the foot of the river ranges point up the brick piers.
      float u=localP.x, ht=survey.y-1.61;
      if(ht>0.&&ht<10.){
        float off=u< -19.?-39.02:u>17.?17.56:-13.43;
        float v=u< -19.?-13.286:u>17.?-29.406:3.05;
        float ds=u< -19.?6.41:u>17.?6.544:4.54;
        float bay=clamp(floor((u-off)/ds+.5),0.,off< -19.?3.:off>17.?2.:4.);
        float gap=u-(off+ds*bay);
        float beam=exp(-gap*gap/(.033+.102*ht*ht)-.429*ht);
        spill+=7.8*beam*(1.-smoothstep(.27,.69,abs(localP.y-v)));
      }
      outgoingLight+=diffuseColor.rgb*vec3(1.27,.715,.334)*min(spill,5.);
    }
    #include <opaque_fragment>`)
 }
}
export function updateDepth(r,scene,camera,omit){
 clipNear.value=camera.near
 r.getDrawingBufferSize(size);lens.set(camera.projectionMatrix.elements[0],camera.projectionMatrix.elements[5])
 if(prepass.width!==size.x||prepass.height!==size.y)prepass.setSize(size.x,size.y)
 const sky=scene.background
 scene.background=null;scene.overrideMaterial=mask
 for(const o of omit)o.visible=false
 r.setRenderTarget(prepass);r.render(scene,camera);r.setRenderTarget(null)
 for(const o of omit)o.visible=true
 scene.overrideMaterial=null;scene.background=sky
}
export function paint(r,scene,camera,omit,lightweight=false){
 if(!lightweight)updateDepth(r,scene,camera,omit)
 contact.value=!lightweight;r.render(scene,camera);contact.value=false
}
// Re-use the solid pass for cursor focus. Reading a single pixel once per
// gesture avoids testing every triangle of the rigging and plants in JS.
const pixel=new T.WebGLRenderTarget(1,1,{depthBuffer:false})
const sample=new T.Scene(),flat=new T.OrthographicCamera(-1,1,1,-1,0,1)
const point={value:new T.Vector2()},rgba=new Uint8Array(4)
sample.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
 uniforms:{image:{value:depth},point},
 vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
 fragmentShader:`uniform highp sampler2D image;uniform vec2 point;
 void main(){
   float d=min(16777215.,floor(texture2D(image,point).x*16777215.+.5));
   gl_FragColor=vec4(mod(d,256.),mod(floor(d/256.),256.),floor(d/65536.),255.)/255.;
 }`
})))
export function depthPoint(renderer,camera,x,y){
 if(!prepass.width)return
 point.value.set(x,y)
 renderer.setRenderTarget(pixel);renderer.render(sample,flat)
 renderer.readRenderTargetPixels(pixel,0,0,1,1,rgba)
 renderer.setRenderTarget(null)
 const d=(rgba[0]+256*rgba[1]+65536*rgba[2])/16777215
 if(d>.9999997)return
 return new T.Vector3(x*2-1,y*2-1,d*2-1).unproject(camera)
}
