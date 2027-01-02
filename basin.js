// Each polygon of water retains its own metre datum and projection.
// Clipped reflections have no dependence on which side of the quay the eye is on.
import * as T from 'three'
const section=new T.Plane(new T.Vector3(0,1,0),0)
const basin=new T.Scene(), sun=new T.DirectionalLight(0xffffff), fill=new T.HemisphereLight(0xc1dbff,0xffefd8)
basin.add(sun,fill)
const levels={dock:-.62, river:-2.32, chamber:-.993}
const layers=Object.fromEntries(Object.entries(levels).map(([name,y])=>[name,{
  y,triangles:[],camera:new T.PerspectiveCamera(),parallel:new T.OrthographicCamera(),
  projection:{value:new T.Matrix4()},target:new T.WebGLRenderTarget(744,484,{type:T.HalfFloatType})
}]))
const reflectable=new Map(),surfaces=[]
export function registerSurface(o){
  const m=o.material,k=m.name,l=layers[k],g=o.geometry
  if(k==='glass'||k==='clear')collectPanes(g)
  if(l){
    // A simple water colour in the glass avoids recursive mirror passes.
    const water=new T.Mesh(g,new T.MeshLambertMaterial({color:0x406877,side:T.DoubleSide,clippingPlanes:[section]}))
    water.visible=false;basin.add(water);paneWater.push(water)
    const index=g.getIndex(),attr=g.attributes.position
    for(let i=0;i<index.count;i+=3)l.triangles.push([0,1,2].map(j=>new T.Vector3().fromBufferAttribute(attr,index.getX(i+j))))
    return
  }
  if(['net','taut','clear'].includes(k))return
  if(!reflectable.has(m)){
    const copy=new T.MeshLambertMaterial({color:m.color,map:m.map,vertexColors:m.vertexColors,alphaTest:m.alphaTest,
      side:T.DoubleSide,clippingPlanes:[section]})
    reflectable.set(m,copy)
  }
  const copy=o.isInstancedMesh?o.clone():new T.Mesh(g)
  copy.material=reflectable.get(m);copy.matrixAutoUpdate=false;copy.matrix.copy(o.matrixWorld);copy.matrixWorld.copy(o.matrixWorld);copy.matrixWorldAutoUpdate=false
  if(!g.boundingBox)g.computeBoundingBox()
  copy.frustumCulled=false;surfaces.push(copy);basin.add(copy)
}
export function configureLight(scene,key,hemi){
  basin.background=scene.background
  basin.backgroundIntensity=scene.backgroundIntensity;basin.backgroundRotation.copy(scene.backgroundRotation);basin.fog=scene.fog
  sun.position.copy(key.position).sub(key.target.position)
  sun.color.copy(key.color);sun.intensity=key.intensity*.79;fill.intensity=hemi.intensity*1.27
  for(const [m,c] of reflectable){c.emissive.copy(m.emissive);c.emissiveIntensity=m.emissiveIntensity*.64}
}
const vp=new T.Matrix4(),frustum=new T.Frustum()
const visible=new T.Frustum(),crop=new T.Matrix4(),sample=new T.Vector3()
// Clip each water triangle in world space, including those whose vertices
// are all off screen. The reflected ray has unchanged screen x and reversed y.
function footprint(triangles){
 let left=1,right=-1,top=-1,bottom=1
 for(const triangle of triangles){
   let poly=triangle
   for(const plane of frustum.planes){
     const n=poly.length
     if(!n)break
     let a=poly[n-1],d=plane.distanceToPoint(a),out=[]
     for(const b of poly){
       const f=plane.distanceToPoint(b)
       if((d>=0)!==(f>=0))out.push(a.clone().lerp(b,d/(d-f)))
       if(f>=0)out.push(b)
       a=b;d=f
     }
     poly=out
   }
   for(const q of poly){
     sample.copy(q).applyMatrix4(vp)
     left=Math.min(left,sample.x);right=Math.max(right,sample.x)
     top=Math.max(top,-sample.y);bottom=Math.min(bottom,-sample.y)
   }
 }
 if(right<left||top<bottom)return null
 // Maximum wave displacement in NDC plus the bilinear filter footprint.
 return [Math.max(-1,left-.043),Math.min(1,right+.043),Math.max(-1,bottom-.124),Math.min(1,top+.124)]
}
// Regression test only. Poison stale pixels so the optimized pass must
// repopulate everything that can contribute to the final image.
export function clearReflections(r){
 const color=r.getClearColor(new T.Color()),alpha=r.getClearAlpha()
 r.setClearColor(0xff00ff,1)
 for(const l of Object.values(layers)){
   l.target.scissorTest=false;r.setRenderTarget(l.target);r.clear()
 }
 r.setRenderTarget(null);r.setClearColor(color,alpha)
}
export function reflect(r,cam,whole=false){
  cam.updateMatrixWorld()
  frustum.setFromProjectionMatrix(vp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
  r.localClippingEnabled=true
  for(const l of Object.values(layers)){
    const rect=whole?[-1,1,-1,1]:footprint(l.triangles)
    if(!rect)continue
    const h=l.y,m=cam.isOrthographicCamera?l.parallel:l.camera
    section.constant=-h+.002
    m.copy(cam)
    m.position.y=2*h-cam.position.y
    const dir=cam.getWorldDirection(new T.Vector3());dir.y*=-1
    m.up.setFromMatrixColumn(cam.matrixWorld,1);m.up.x*=-1;m.up.z*=-1
    m.lookAt(m.position.clone().add(dir));m.updateMatrixWorld()
    l.projection.value.multiplyMatrices(m.projectionMatrix,m.matrixWorldInverse)
    const [a,b,c,d]=rect
    crop.set(2/(b-a),0,0,-(b+a)/(b-a),0,2/(d-c),0,-(d+c)/(d-c),0,0,1,0,0,0,0,1)
    visible.setFromProjectionMatrix(crop.multiply(l.projection.value))
    for(const o of surfaces){
      const box=o.isInstancedMesh?o.boundingBox:o.geometry.boundingBox
      o.visible=whole||(box.max.y>=h-.003&&visible.intersectsBox(box))
    }
    const t=l.target,w=t.width*.5,u=t.height*.5
    const x=Math.floor((1+a)*w),y=Math.floor((1+c)*u)
    t.scissor.set(x,y,Math.ceil((1+b)*w)-x,Math.ceil((1+d)*u)-y);t.scissorTest=true
    r.setRenderTarget(t);r.render(basin,m)
  }
  r.setRenderTarget(null);r.localClippingEnabled=false
}
// Seeded circular convolution of slope noise. Three different scales in world
// metres are mip-filtered before the specular lobe is evaluated.
function ripples(){
 const n=256,stride=n*n,out=new Uint8Array(stride*4),a=new Float32Array(stride)
 let seed=45103411
 for(let i=0;i<stride;i++){seed=(1664525*seed+1013904223)>>>0;a[i]=(seed/4294967296)-.5}
 const at=(x,y)=>((y&255)<<8)+(x&255)
 for(let i=0;i<4;i++){
   const d=i<3?1:n,b=a.slice()
   for(let y=0;y<n;y++)for(let x=0;x<n;x++){
     const t=at(x,y)
     const value=k=>d===1?b[at(x+k,y)]:b[at(x,y+k)]
     a[t]=(value(-2)+4*value(-1)+6*value(0)+4*value(1)+value(2))/16
   }
 }
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const offset=4*at(x,y)
   out[offset]=T.MathUtils.clamp(128+1100*(a[at(x+1,y)]-a[at(x-1,y)]),0,255)
   out[offset+1]=T.MathUtils.clamp(128+760*(a[at(x,y+1)]-a[at(x,y-1)]),0,255)
   out[offset+2]=T.MathUtils.clamp(128+600*a[at(x,y)],0,255);out[offset+3]=255
 }
 const tex=new T.DataTexture(out,n,n)
 tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
 tex.generateMipmaps=true;tex.needsUpdate=true;tex.anisotropy=4
 return tex
}
const waves=ripples()
export function waterMaterial(m,k){
  const l=layers[k]
  m.color.set(k==='dock'?0x35463a:k==='chamber'?0x3c402c:0x6b6654);m.metalness=.12;m.roughness=.238
  m.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 waterPos;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwaterPos=position;')
    Object.assign(s.uniforms,{surfaceTex:{value:l.target.texture},projected:l.projection,slopes:{value:waves}})
    s.fragmentShader='uniform sampler2D surfaceTex,slopes; uniform mat4 projected; varying vec3 waterPos;\n'+s.fragmentShader
      .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec2 wp=waterPos.xz;
      vec3 chop=texture2D(slopes,mat2(.128,.058,-.058,.128)*wp).rgb-.5;
      vec3 swell=texture2D(slopes,mat2(.019,-.027,.027,.019)*wp).rgb-.5;
      vec3 wind=texture2D(slopes,mat2(.391,-.072,.072,.391)*wp).rgb-.5;
      vec3 flow=texture2D(slopes,wp*.0082).rgb-.5;
      vec2 slope=(chop.xy*vec2(.42,.86)+swell.yx*.47+wind.xy*.36)*(.9+flow.z);
      normal=normalize(normal+mat3(viewMatrix)*vec3(.093*slope.x,0.,.124*slope.y));`)
      .replace('#include <opaque_fragment>',`
      vec4 q=projected*vec4(waterPos,1.);
      vec2 st=.5+.5*q.xy/q.w;
      vec2 wave=slope*vec2(.011,.039);
      float edgeDist=min(min(st.x,st.y),min(1.-st.x,1.-st.y));
      vec3 lit=texture2D(surfaceTex,clamp(st+wave*smoothstep(0.,.03,edgeDist),.0001,.9999)).rgb;
      vec3 eye=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
      float facing=clamp(abs(dot(eye,normal)),0.,1.);
      float fres=.17+.64*pow(1.-facing,2.15);
      vec3 bed=outgoingLight*vec3(.59,.665,.49)*(.92+.37*flow.x+.17*swell.z);
      vec3 incident=lit*vec3(.85,.92,.89);
      vec3 water=mix(bed,incident,fres);
      outgoingLight=water/(1.+.29*max(water.r,max(water.g,water.b)))+vec3(.003,.005,.002);
      #include <opaque_fragment>`)
  }
  // The uniforms carry a different projected image for each surface.
  m.customProgramCacheKey=()=>k
}


// A reflected camera is valid only on its own plane. Reuse the static
// low-cost waterfront scene, clipping everything behind the glass.
const paneWater=[],panes=new Map(), mirrors=Array.from({length:2},()=>({
 target:new T.WebGLRenderTarget(896,600,{type:T.HalfFloatType}),
 projection:new T.Matrix4(),plane:new T.Vector4(0,0,0,1000)
}))
export const paneUniforms={paneBlend:{value:new T.Vector2()}}
mirrors.forEach(({target,projection,plane},i)=>{
 paneUniforms['paneImage'+i]={value:target.texture}
 paneUniforms['paneProjection'+i]={value:projection}
 paneUniforms['panePlane'+i]={value:plane}
})
function collectPanes(g){
 const pos=g.attributes.position,index=g.index
 const tri=new T.Triangle(),n=new T.Vector3()
 for(let i=0;i<index.count;i+=3){
   tri.setFromAttributeAndIndices(pos,index.getX(i),index.getX(i+1),index.getX(i+2))
   tri.getNormal(n)
   const area=tri.getArea()
   if(Math.abs(n.y)>.02||area<.003)continue
   n.y=0;n.normalize()
   if((Math.abs(n.x)>.5?n.x:n.z)<0)n.negate()
   const center=tri.getMidpoint(new T.Vector3()),d=-n.dot(center)
   const key=Math.round(n.x*250)+','+Math.round(n.z*250)+','+Math.round(d*10)
   if(!panes.has(key))panes.set(key,{plane:new T.Plane(n.clone(),d),parts:[]})
   panes.get(key).parts.push({center,area,radius:Math.sqrt(area)})
 }
}
const direction=new T.Vector3(),line=new T.Vector3(),point=new T.Vector3()
export function reflectPanes(r,cam,smooth){
 const visiblePlanes=[]
 cam.getWorldDirection(direction)
 const lens=cam.projectionMatrix.elements[5]
 for(const group of panes.values()){
   const {plane,parts}=group
   const distance=Math.abs(plane.distanceToPoint(cam.position))
   let score=0
   for(const {center,area,radius} of parts){
     line.subVectors(center,cam.position)
     const depth=line.dot(direction)
     if(depth<=0||depth>155)continue
     point.copy(center).applyMatrix4(vp)
     const scale=cam.isOrthographicCamera?lens:lens/depth
     const margin=Math.max(Math.abs(point.x),Math.abs(point.y))
     if(margin>1.05+radius*scale)continue
     const cosine=cam.isOrthographicCamera?Math.abs(direction.dot(plane.normal)):distance/line.length()
     score+=area*scale*scale*cosine/(1+margin*margin)*(1-T.MathUtils.smoothstep(margin,.84,1.05+radius*scale))
   }
   if(score>.006)visiblePlanes.push({plane,score})
 }
 visiblePlanes.sort((a,b)=>b.score-a.score)
 r.localClippingEnabled=true
 for(const water of paneWater)water.visible=true
 const budget=smooth?1:2
 const cutoff=visiblePlanes[budget]?.score??.006
 for(const [i,mirror] of mirrors.entries()){
   const {projection,plane,target}=mirror
   plane.set(0,0,0,1000)
   const weight=i<budget&&visiblePlanes[i]?T.MathUtils.smoothstep(visiblePlanes[i].score-cutoff,0,.018):0
   paneUniforms.paneBlend.value.setComponent(i,weight)
   if(!weight)continue
   section.copy(visiblePlanes[i].plane)
   if(section.distanceToPoint(cam.position)<0)section.negate()
   const n=section.normal
   plane.set(n.x,n.y,n.z,section.constant)
   const m=cam.clone()
   m.position.addScaledVector(n,-2*section.distanceToPoint(cam.position))
   m.up.setFromMatrixColumn(cam.matrixWorld,1).reflect(n)
   m.lookAt(point.copy(m.position).add(line.copy(direction).reflect(n)))
   m.updateMatrixWorld()
   projection.multiplyMatrices(m.projectionMatrix,m.matrixWorldInverse)
   visible.setFromProjectionMatrix(projection)
   section.constant-=.025
   for(const o of surfaces){
     const box=o.isInstancedMesh?o.boundingBox:o.geometry.boundingBox
     point.set(n.x>0?box.max.x:box.min.x,0,n.z>0?box.max.z:box.min.z)
     o.visible=section.distanceToPoint(point)>0&&visible.intersectsBox(box)
   }
   r.setRenderTarget(target);r.render(basin,m)
 }
 for(const water of paneWater)water.visible=false
 section.setComponents(0,1,0,0)
 r.setRenderTarget(null);r.localClippingEnabled=false
}
