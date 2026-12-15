// One static WebGL frame per step. Each eye has a separate camera origin.
const vertex = `
attribute vec2 p;
void main(){ gl_Position = vec4(p, 0., 1.); }`;
const fragment = `
precision highp float;
uniform vec2 size;
uniform float eye;
uniform float turn;
uniform bool masked;
uniform bool stale;

float hash(vec2 p){ return fract(sin(dot(p,vec2(41.23,73.11)))*1731.13); }
float ridge(float x, float seed) {
  return .052*sin(9.*x+seed) + .033*cos(19.*x+seed) + .018*cos(37.*x+seed) +
         .009*sin(73.*x+seed) + .005*cos(160.*x+seed);
}
mat2 rotate(float a){ return mat2(cos(a),-sin(a),sin(a),cos(a)); }
void main(){
  vec2 uv=gl_FragCoord.xy/size;
  if(masked && uv.x < .325*(1.-uv.y)){gl_FragColor=vec4(.018,.039,.081,1.);return;}
  vec2 q=(gl_FragCoord.xy-size*.5)/size.y;
  vec3 night=vec3(.025,.041,.16);
  vec3 sky=mix(vec3(.28,.23,.63),night,smoothstep(-.24,.49,q.y));
  sky+=vec3(.55,.23,.16)*exp(-abs(q.y+.12)*8.);
  float star=hash(floor(q*140.));
  sky+=vec3(.65,.88,1.)*step(.983,star)*(1.-smoothstep(.015,.16,length(fract(q*140.)-.5)));
  vec2 moon=q-vec2(.21,.21);
  sky+=vec3(.32,.22,.3)*exp(-length(moon)*13.);
  sky=mix(sky,vec3(1.,.82,.62),1.-smoothstep(.046,.048,length(moon)));
  for(int i=0;i<4;i++){
    float n=float(i);
    float h=ridge(q.x+eye*n*.07,n*3.9)-.037*n-.04;
    if(q.y<h) sky=mix(vec3(.37,.28,.58),vec3(.033,.06,.2),n/3.);
  }
  if(q.y<-.178){
    float d=1./(-q.y-.15);
    vec2 grid=vec2((q.x+eye*.7)*d,d)*.55;
    vec2 line=abs(fract(grid+.5)-.5);
    float strength=(1.-smoothstep(.0,.018,min(line.x,line.y)))*smoothstep(.02,.24,-q.y-.15);
    sky=mix(vec3(.018,.04,.13),vec3(.31,.24,.53),exp((q.y+.178)*15.))+
        vec3(.12,.52,.66)*strength*.63;
    sky+=vec3(.02,.37,.52)*exp(-length(vec2((q.x+eye*.3)*1.8,(q.y+.263)*6.))*6.);
  }
  vec3 ro=vec3(eye,0.,2.4);
  vec3 rd=normalize(vec3(q.x,q.y-.015,-1.55));
  vec3 ink=stale ? vec3(1.,.24,.09) : vec3(.18,.98,.93);
  vec2 orbit=q+vec2(eye*.64,-.015);
  orbit*=rotate(.32);
  float radius=length(orbit*vec2(1.,4.));
  float rim=1.-smoothstep(.001,.005,abs(radius-.22));
  sky+=ink*exp(-length(orbit)*6.)*.32;
  if(orbit.y>0.) sky+=ink*rim*.75;
  mat2 spin=rotate(.36+turn);
  float t=1.9;
  for(int i=0;i<32;i++){
    vec3 p=ro+t*rd;
    p.xz*=spin;
    vec3 a=abs(p)*vec3(1.,.72,1.);
    float dist=(a.x+a.y+a.z-.208)*.57;
    if(dist<.0006){
      vec3 n=normalize(sign(p)*vec3(1.,.72,1.));
      float light=.48+.49*dot(n,normalize(vec3(.63,.81,.28)));
      float edge=1.-smoothstep(.0,.004,min(a.x,min(a.y,a.z)));
      sky=mix(vec3(.06,.09,.28),ink,light)+ink*.22*abs(p.y)*3.+edge*vec3(.47);
      break;
    }
    t+=dist;
    if(t>2.9) break;
  }
  if(orbit.y<=0.) sky+=ink*rim;
  gl_FragColor=vec4(sky,1.);
}`;

export function makeRenderer(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program, 'p');
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const loc = (name) => gl.getUniformLocation(program, name);
  const u = Object.fromEntries(['size', 'eye', 'turn', 'masked', 'stale'].map((n) => [n, loc(n)]));
  return ({ eye, frame, masked, stale }) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(u.size, canvas.width, canvas.height);
    gl.uniform1f(u.eye, eye === 'none' ? 0 : eye === 'left' ? -0.032 : 0.032);
    gl.uniform1f(u.turn, frame * 0.18);
    gl.uniform1i(u.masked, masked);
    gl.uniform1i(u.stale, stale);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
