import {connectionRadius,overviewRadius} from './overview.js';

// Keep coordinates in layout space. Zoom and pan update uniforms only.
const vertex=`#version 300 es
layout(location=0) in vec2 pos;
layout(location=1) in float radius;
layout(location=2) in vec4 color;
layout(location=3) in float category;
layout(location=4) in vec3 offsetFromTarget;
uniform float remaining;
uniform vec4 sizes;
uniform vec4 camera;
uniform float scale;
uniform float pixelRatio;
out vec4 tint;
out float r;
flat out float diameter;
void main(){
  gl_Position=vec4((pos+offsetFromTarget.xy*remaining)*camera.xy+camera.zw,0.,1.);
  r=(abs(radius)*sizes[int(category)]+offsetFromTarget.z*remaining)*scale;
  diameter=ceil(2.*r+1.);
  gl_PointSize=diameter;
  tint=color;
}`;
const fragment=`#version 300 es
precision highp float;
in vec4 tint;
in float r;
flat in float diameter;
uniform bool lines;
uniform bool coiLine;
uniform float opacity;
out vec4 result;
void main(){
  if(lines){
    result=vec4((coiLine?vec3(187.,73.,35.):vec3(76.,87.,100.))/255.*opacity,opacity);
    return;
  }
  float dist=length(gl_PointCoord-.5)*diameter;
  float coverage=clamp(r+.5-dist,0.,1.);
  if(r<.5)coverage=3.141593*r*r*max(0.,1.-dist);
  float a=tint.a*opacity*coverage;
  result=vec4(tint.rgb*a,a);
}`;

export function createNetworkGL(canvas){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,depth:false,premultipliedAlpha:true});
  if(!gl)return null;
  const program=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,src);
    gl.compileShader(shader);
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS)){
    const message=gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw Error(message);
  }
  gl.useProgram(program);
  const uniform=name=>gl.getUniformLocation(program,name);
  const sizes=uniform('sizes'),remaining=uniform('remaining');
  const offsets=gl.createBuffer();
  const camera=uniform('camera'),scale=uniform('scale'),ratio=uniform('pixelRatio');
  const coiLine=uniform('coiLine'),lines=uniform('lines'),opacity=uniform('opacity');
  const vertices=gl.createBuffer(),indices=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);
  for(let i=0;i<4;i++)gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(0,2,gl.FLOAT,false,20,0);
  gl.vertexAttribPointer(1,1,gl.FLOAT,false,20,8);
  gl.vertexAttribPointer(2,4,gl.UNSIGNED_BYTE,true,20,12);
  gl.vertexAttribPointer(3,1,gl.FLOAT,false,20,16);
  gl.bindBuffer(gl.ARRAY_BUFFER,offsets);
  gl.vertexAttribPointer(4,3,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
  gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  let previous,style,hover,transform;
  let edgeCount=0,mutedCount=0,coiCount=0;
  function render(view,state){
    const {width,height,dpr,t,cx,cy,baseScale,searchPmids,matchedNodes,show,dim}=state;
    const changed=previous!==view;
    const restyle=changed || style.palette!==state.palette || style.searchPmids!==searchPmids || style.matchedNodes!==matchedNodes || style.show!==show;
    const resize=canvas.width!==Math.floor(width*dpr)||canvas.height!==Math.floor(height*dpr);
    if(gl.isContextLost())return false;
    if(!state.motion && !style?.motion && !restyle && !resize && transform===t && hover===dim && style.sizes===state.sizes)return true;
    if(resize){
      canvas.width=Math.floor(width*dpr);canvas.height=Math.floor(height*dpr);
      gl.viewport(0,0,canvas.width,canvas.height);
    }
    const {nodes}=view;
    if(restyle){
      const floats=new Float32Array(nodes.length*5),bytes=new Uint8Array(floats.buffer);
      const colors={Paper:[193,155,218],Org:[222,90,53],Author:[128,181,223],Policy:[20,130,102]};
      const highlight=[188,66,28];
      const shades=view.steps && state.palette?.map(row=>Object.fromEntries(
        Object.entries(row).map(([key,hex])=>[key,hex.slice(1).match(/../g).map(v=>parseInt(v,16))])
      ));
      for(let i=0;i<nodes.length;i++){
        const n=nodes[i],j=i*5;
        floats[j+4]=n.label==='Author'?0:n.label==='Paper'?1:n.label==='Policy'?3:2;
        const match=matchedNodes?.has(n.id)||(n.label==='Paper'&&searchPmids?.has(n.name));
        const shade=shades?.[Math.min(3,view.steps.get(n.id)??3)]?.[n.label];
        const rgb=n.muted?[211,209,204]:shade?shade:match?highlight:colors[n.label];
        floats[j]=n.x;floats[j+1]=n.y;floats[j+2]=(view.focus?connectionRadius(n):overviewRadius(n))*(match?-1:1);
        bytes.set(rgb,j*4+12);
        bytes[j*4+15]=show[n.label]?(searchPmids&&!match?59:255):0;
      }
      gl.bufferData(gl.ARRAY_BUFFER,floats,gl.STATIC_DRAW);
    }
    if(state.motion!==style?.motion){
      if(state.motion){
        gl.bindBuffer(gl.ARRAY_BUFFER,offsets);
        gl.bufferData(gl.ARRAY_BUFFER,state.motion.delta,gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER,vertices);
        gl.enableVertexAttribArray(4);
      }else gl.disableVertexAttribArray(4);
    }
    gl.uniform1f(remaining,state.motion?.left??0);
    gl.uniform4f(sizes,state.sizes.Author,state.sizes.Paper,state.sizes.Org,1);
    if(changed || style.show!==show){
      const order=state.edgeIndices(show);
      edgeCount=order.length/2;
      mutedCount=order.mutedCount||0;coiCount=order.coiCount||0;
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,order,gl.STATIC_DRAW);
    }
    const k=baseScale*t.k;
    gl.uniform4f(camera,2*k/width,-2*k/height,
      2*(t.x+t.k*width/2-cx*k)/width-1,1-2*(t.y+t.k*height/2-cy*k)/height);
    const density=Math.min(1,Math.sqrt(width*height/nodes.length)/24);
    const radiusScale=view.focus?Math.min(Math.sqrt(t.k),k):Math.min(k,Math.max(.07,density)*2*Math.sqrt(t.k));
    gl.uniform1f(scale,dpr*radiusScale);
    gl.uniform1f(ratio,dpr);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if(!dim){
      gl.disable(gl.BLEND);
      gl.uniform1i(lines,1);gl.uniform1i(coiLine,0);
      if(mutedCount){
        gl.uniform1f(opacity,edgeCount>3000?.012:.08);
        gl.drawElements(gl.LINES,mutedCount*2,gl.UNSIGNED_INT,0);
      }
      gl.uniform1f(opacity,edgeCount-mutedCount>3000 ? .045 : .23);
      gl.drawElements(gl.LINES,(edgeCount-mutedCount-coiCount)*2,gl.UNSIGNED_INT,mutedCount*8);
      if(coiCount){
        gl.uniform1i(coiLine,1);
        gl.drawElements(gl.LINES,coiCount*2,gl.UNSIGNED_INT,(edgeCount-coiCount)*8);
      }
    }
    gl.enable(gl.BLEND);
    gl.uniform1i(lines,0);
    gl.uniform1f(opacity,dim ? .1 : 1);
    gl.drawArrays(gl.POINTS,0,nodes.length);
    if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL network draw failed');
    previous=view;style=state;transform=t;hover=dim;
    return true;
  }
  return {render,reset(){gl.disableVertexAttribArray(4);previous=style=transform=null;},destroy(){
    gl.deleteBuffer(offsets);gl.deleteBuffer(vertices);gl.deleteBuffer(indices);gl.deleteProgram(program);
  }};
}
