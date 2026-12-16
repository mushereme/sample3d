import bpy, bmesh, math, random, sys
from mathutils import Vector
from pathlib import Path
HERE=Path(__file__).resolve().parent
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene

def lin(c): return tuple(((v/255)/12.92 if v/255<=.04045 else (((v/255)+.055)/1.055)**2.4) for v in c)+(1,)
def mat(name,col=(200,200,200),rough=.6,metal=0.0,tex=None,bump=0.0):
    m=bpy.data.materials.new(name); m.use_nodes=True
    nt=m.node_tree; b=nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=lin(col); b.inputs['Roughness'].default_value=rough
    b.inputs['Metallic'].default_value=metal; m.diffuse_color=lin(col)
    if tex:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(str(HERE/'tex'/f'{tex}.png'))
        nt.links.new(t.outputs['Color'],b.inputs['Base Color'])
        if bump:
            n=nt.nodes.new('ShaderNodeBump'); n.inputs['Strength'].default_value=bump; n.inputs['Distance'].default_value=.03
            nt.links.new(t.outputs['Color'],n.inputs['Height']); nt.links.new(n.outputs['Normal'],b.inputs['Normal'])
    return m
STONE=mat('Stone cladding',rough=.55,tex='stone',bump=.4)
CURT=mat('Curtain wall glass',rough=.08,metal=.55,tex='curtain')
MARB=mat('Marble light',rough=.18,tex='marble')
MARBD=mat('Marble dark',rough=.18,tex='marble_dark')
DECK=mat('Red deck',rough=.3,tex='deck',bump=.3)
PAVE=mat('Paving',rough=.7,tex='paving',bump=.5)
ASPH=mat('Ground',rough=.9,tex='asphalt'); GRASS=mat('Grass',rough=.95,tex='grass')
GL=[mat(f'Glass {i}',c,.06,.85) for i,c in enumerate([(70,135,190),(95,160,205),(50,105,165),(120,175,200)])]
GLD=mat('Glass dark',(40,85,100),.08,.7)
FRAME=mat('Frame grey',(92,100,110),.4,.6); ALU=mat('Aluminium',(185,188,190),.35,.8)
RED=mat('Red fascia',(196,22,30),.3); GREY=mat('Grey metal',(140,142,146),.4,.5)
CAP=mat('Roof slab',(190,174,140),.6); ROOF=mat('Roof membrane',(90,90,92),.9)
BRONZE=mat('Statue',(150,138,108),.55,.45); BRASS=mat('Sign brass',(172,152,104),.35,.9)
WOOD=mat('Bench wood',(150,80,40),.5); TEAL=mat('Bench frame',(30,120,120),.4,.5)
SIGNR=mat('Roof sign red',(190,30,40),.4); PINE=mat('Pine',(45,85,45),.9)

colls={}
def coll(n):
    if n not in colls:
        c=bpy.data.collections.new(n); S.collection.children.link(c); colls[n]=c
    return colls[n]
CUR='Building'
def obj(name,me):
    o=bpy.data.objects.new(name,me); coll(CUR).objects.link(o); return o
TS={'Stone cladding':(4.8,3.3),'Curtain wall glass':(11,6.6),'Marble light':(3,3),'Marble dark':(3,3),
    'Red deck':(4,4),'Paving':(4,4),'Ground':(8,8),'Grass':(4,4)}
def poly(name,verts,faces,m,uvoff=(0,0)):
    me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.update(); me.materials.append(m)
    tw,th=TS.get(m.name,(2,2)); uv=me.uv_layers.new()
    for p in me.polygons:
        n=p.normal
        for li in p.loop_indices:
            v=me.vertices[me.loops[li].vertex_index].co
            if abs(n.z)>.7: u,w=v.x,v.y
            elif abs(n.x)>abs(n.y): u,w=v.y*(1 if n.x>0 else -1),v.z
            else: u,w=v.x*(1 if n.y<0 else -1),v.z
            uv.data[li].uv=((u-uvoff[0])/tw,(w-uvoff[1])/th)
    return obj(name,me)
F=[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
def box(x0,y0,z0,x1,y1,z1,m,name='box',uvoff=(0,0),bev=0):
    v=[(x0,y0,z0),(x1,y0,z0),(x1,y1,z0),(x0,y1,z0),(x0,y0,z1),(x1,y0,z1),(x1,y1,z1),(x0,y1,z1)]
    o=poly(name,v,F,m,uvoff)
    if bev:
        md=o.modifiers.new('bevel','BEVEL'); md.width=bev; md.segments=2
    return o
def rod(p0,p1,r0,r1,m,seg=10,name='rod'):
    bm=bmesh.new(); d=Vector(p1)-Vector(p0)
    bmesh.ops.create_cone(bm,cap_ends=True,segments=seg,radius1=r0,radius2=r1,depth=d.length)
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(m)
    o=obj(name,me); o.location=(Vector(p0)+Vector(p1))/2
    o.rotation_mode='QUATERNION'; o.rotation_quaternion=d.to_track_quat('Z','Y'); return o
def ball(p,r,m,sc=(1,1,1),sub=2,name='ball'):
    bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=sub,radius=r)
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(m)
    for p_ in me.polygons: p_.use_smooth=True
    o=obj(name,me); o.location=p; o.scale=sc; return o

# ---------- facade helper: a face defined by origin, along-vector u, outward normal n ----------
def fbox(o,u,n,a0,a1,z0,z1,d0,d1,m,name='f'):
    pts=[Vector(o)+Vector(u)*a+Vector(n)*d for a in (a0,a1) for d in (d0,d1)]
    xs=[p.x for p in pts]; ys=[p.y for p in pts]
    return box(min(xs),min(ys),z0,max(xs),max(ys),z1,m,name)
FL=3.3; BASE=5.6; NF=15; TOP=BASE+FL*(NF-1)+.9   # ~52.7 m
def window(o,u,n,a,z,w,h,panes):
    fbox(o,u,n,a-w/2-.08,a+w/2+.08,z-.08,z+h+.08,0,.07,FRAME,'window_frame')
    pw=w/panes
    for i in range(panes):
        fbox(o,u,n,a-w/2+i*pw+.04,a-w/2+(i+1)*pw-.04,z+.04,z+h-.04,0,.1,
             random.choices([GLD,GL[2],GL[0]],[6,2,1])[0],'window_glass')
    fbox(o,u,n,a-w/2-.15,a+w/2+.15,z-.18,z-.08,0,.14,ALU,'sill')
def windows(o,u,n,a,w,panes,f0=0):
    for f in range(f0,NF-1): window(o,u,n,a,BASE+FL*f+.85,w,1.7,panes)
def glazed(o,u,n,a0,a1,z0,z1,step,cols,depth=.35):
    fbox(o,u,n,a0,a1,z0,z1,0,depth-.08,FRAME,'glazing_frame')
    cw=(a1-a0)/cols; z=z0
    while z<z1-.3:
        zz=min(z+step,z1); tone=random.choice(GL[:3])
        for c in range(cols):
            a=a0+c*cw
            for lo,hi in ((z+.1,z+(zz-z)*.68),(z+(zz-z)*.68+.08,zz-.08)):
                fbox(o,u,n,a+.05,a+cw-.05,lo,hi,0,depth,tone if random.random()<.85 else GL[3],'pane')
        fbox(o,u,n,a0-.05,a1+.05,z-.06,z+.08,0,depth+.12,FRAME,'floor_band'); z=zz

# ---------- towers ----------
def tower(sg):
    # sg=-1 left, +1 right.  x measured from centre axis
    X=lambda a:sg*a
    def b(a0,a1,y0,y1,z0,z1,m,nm,**k): return box(min(X(a0),X(a1)),y0,z0,max(X(a0),X(a1)),y1,z1,m,nm,**k)
    xi,xo=12,34
    b(xi,xo,0,30,BASE,TOP,STONE,'tower_body')
    b(xi+3.2,xo-2.5,-.6,0,BASE,TOP+.6,STONE,'tower_front_bay')
    # dark glazed ground storey
    b(xi+.4,xo-.4,.5,29.5,0,BASE,GLD,'ground_glass')
    for a in [xi+.4+i*(xo-xi-.8)/9 for i in range(10)]:
        b(a-.06,a+.06,.38,.5,0,BASE,ALU,'mullion')
    for k in range(14):
        y=.5+k*29/13
        b(xi+.28,xi+.4,y-.06,y+.06,0,BASE,ALU,'mullion'); b(xo-.4,xo-.28,y-.06,y+.06,0,BASE,ALU,'mullion')
    for z in (2.9,BASE-.15):
        b(xi+.25,xo-.25,.35,29.6,z,z+.15,FRAME,'transom')
    # front face: a measured from centre axis
    front=((0,-.6,0),(sg,0,0),(0,-1,0))
    windows(*front,a=29.0,w=3.0,panes=3)
    windows(*front,a=24.8,w=1.5,panes=2)
    # stepped glass bay near the inner side
    glazed(*front,15.6,19.4,BASE,TOP+.2,FL,3,.55)
    glazed((0,0,0),(sg,0,0),(0,-1,0),12.15,13.6,BASE,TOP-.4,FL,1,.12)
    windows((0,0,0),(sg,0,0),(0,-1,0),a=32.8,w=1.2,panes=1)
    # courtyard (inner) face
    inner=((X(xi),0,0),(0,1,0),(-sg,0,0))
    windows(*inner,a=3.6,w=1.9,panes=2); windows(*inner,a=9.0,w=1.3,panes=1)
    glazed(*inner,13.2,18.0,BASE,TOP-1.2,FL,4,.3)
    # outer face
    outer=((X(xo),0,0),(0,1,0),(sg,0,0))
    glazed(*outer,.4,3.4,BASE,TOP-.6,FL,2,.45)
    for a in (8,13.5,19,24.5): windows(*outer,a=a,w=1.6,panes=2)
    # back face
    for a in (15,20,25,30): windows((0,30,0),(sg,0,0),(0,1,0),a=a,w=1.8,panes=2)
    # roof: parapet and overhanging slab on posts
    b(xi+.3,xo-.3,.3,29.7,TOP,TOP+.08,ROOF,'roof')
    for a in (xi+1,xi+8,xi+15,xo-1):
        for y in (1,10,20,28): b(a-.15,a+.15,y-.15,y+.15,TOP,TOP+2.2,GREY,'roof_post')
    b(xi+1.6,xo+1.3,-2.0,30.6,TOP+2.2,TOP+2.75,CAP,'roof_slab',bev=.08)
    b(xi+6,xo-7,8,18,TOP,TOP+2.1,STONE,'roof_plant')
tower(-1); tower(1)

# ---------- centre block ----------
CT=43.4; TZ=7.8
box(-12,19,0,12,29,CT,STONE,'centre_core')
# photo-textured curtain wall, one tile = 2 floors
TS['Curtain wall glass']=(24,6.6)
poly('curtain_wall',[(-12,18.9,TZ),(12,18.9,TZ),(12,18.9,CT),(-12,18.9,CT)],[(0,1,2,3)],CURT,(-12,TZ))
for k in range(12):
    z=TZ+k*3.3
    if z<=CT: box(-12,18.72,z-.09,12,18.92,z+.09,FRAME,'band')
for x in (-12,-6,0,6,12): box(x-.08,18.75,TZ,x+.08,18.92,CT,FRAME,'mullion')
box(-12.1,18.6,CT,12.1,29.2,CT+.7,GREY,'centre_parapet',bev=.05)

# ---------- podium: marble wall, doors, red canopy, terrace ----------
CUR='Entrance'
box(-12,16,0,12,19,TZ-.25,MARB,'entrance_wall')
box(-12,13.2,6.2,12,18.9,7.0,MARB,'terrace_edge')
box(-12,12.8,TZ-.8,12,18.9,TZ-.75,GREY,'terrace_floor')
for x0,x1 in ((-10.4,-7.6),(-3.6,3.6),(8.0,10.4)):
    box(x0,15.9,.2,x1,16.02,3.9,GLD,'door_glass')
    n=max(2,round((x1-x0)/1.4))
    for i in range(n+1):
        x=x0+i*(x1-x0)/n; box(x-.06,15.82,.2,x+.06,15.92,3.9,ALU,'door_frame')
    for z in (.2,2.9,3.9): box(x0,15.83,z-.06,x1,15.92,z+.06,ALU,'door_frame')
def prism(pts,z0,z1,m,name):
    n=len(pts); v=[(x,y,z0) for x,y in pts]+[(x,y,z1) for x,y in pts]
    fs=[tuple(range(n))[::-1],tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    return poly(name,v,fs,m)
outline=[(-12,13.8),(-6,12.4),(6,13.4),(12,13.4),(12,18),(-12,18)]
prism(outline,4.9,5.9,RED,'red_canopy')
prism([(x*1.01,y-.15 if y<17 else y) for x,y in outline],5.9,6.2,FRAME,'canopy_roof')
for x in (-6.0,6.0):
    rod((x,13.2,0),(x,13.2,3.4),.42,.42,GREY,16,'canopy_pylon')
    for s in (-1,1): rod((x,13.2,3.0),(x+s*.7,13.2,5.0),.34,.25,GREY,12,'pylon_arm')
for i in range(33):
    x=-12+i*.75; rod((x,13.3,7.0),(x,13.3,8.15),.035,.035,ALU,6,'rail_post')
for z in (7.5,8.15): rod((-12,13.3,z),(12,13.3,z),.06,.06,ALU,8,'rail')
box(6.6,14.6,7.0,11.8,18.8,9.9,GLD,'terrace_room')
for i in range(6): 
    x=6.6+i*1.04; box(x-.05,14.52,7.0,x+.05,14.62,9.9,ALU,'room_frame')
for z in (7.05,9.2,9.95): box(6.5,14.5,z-.07,11.9,18.8,z+.07,ALU,'room_frame')

# ---------- ground ----------
CUR='Courtyard'
box(-75,-55,-.6,75,60,-.2,ASPH,'ground')
box(-34,-22,-.2,34,0,.0,PAVE,'front_paving')
box(-12,0,-.2,12,16,.0,PAVE,'court_paving')
prism([(-7,15.9),(5,15.9),(5,8),(11,-6),(-1.5,-6),(-7,5)],.0,.09,DECK,'deck')
box(7.2,-6,.0,11.7,11,.12,GRASS,'lawn')
box(5.9,-6,0,7.2,11,.45,MARB,'statue_plinth')

# ---------- elongated family sculptures ----------
CUR='Sculptures'
def figure(x,y,h,z=.45,arm=0,dress=False,sit=False):
    k=h/4.0
    hip=z+(1.0 if sit else 1.85)*k
    if sit:
        box(x-.35,y-.3,z,x+.35,y+.3,hip-.1,BRONZE,'seat')
        for s in (-.14,.14):
            rod((x-.8*k,y+s*k,z),(x-.8*k,y+s*k,hip),.06*k,.09*k,BRONZE)
            rod((x-.8*k,y+s*k,hip),(x,y+s*k,hip),.09*k,.11*k,BRONZE)
    elif dress:
        rod((x,y,z),(x,y,hip+.1),.34*k,.1*k,BRONZE,12)
    else:
        for s in (-1,1): rod((x,y+s*.24*k,z),(x,y+s*.07*k,hip),.06*k,.11*k,BRONZE)
    sh=hip+1.35*k
    rod((x,y,hip),(x,y,sh),.1*k,.19*k,BRONZE)
    ball((x,y,sh),.19*k,BRONZE,(.7,1.15,.55))
    rod((x,y,sh),(x-.03,y,sh+.35*k),.06*k,.05*k,BRONZE)
    ball((x-.04,y,sh+.5*k),.16*k,BRONZE,(1,.85,1.3))
    for s in (-1,1):
        a=(x,y+s*.22*k,sh)
        if arm==s or arm==2: e=(x-.1,y+s*.6*k,sh+.25*k); hnd=(x-.1,y+s*.3*k,sh+.95*k)
        else: e=(x-.05,y+s*.38*k,sh-.65*k); hnd=(x-.3*k,y+s*.26*k,sh-1.15*k)
        rod(a,e,.065*k,.05*k,BRONZE,8); rod(e,hnd,.05*k,.035*k,BRONZE,8)
for args in [(11.6,4.4,1),(10.8,4.0,-1),(10.2,2.9,0),(9.0,3.9,0,True),(8.3,4.1,0),(7.7,2.2,0),
             (5.6,4.0,0,True),(4.5,4.2,1),(3.9,2.3,0),(1.4,3.7,0,True),(.7,4.2,0)]:
    y,h,arm,*d=args; figure(6.55,y,h,arm=arm,dress=bool(d))
figure(6.55,-2.6,3.4,sit=True); figure(6.55,-4.2,3.2,sit=True,arm=1)

CUR='Courtyard'
def bench(x,y,along_y=True,frame=TEAL):
    def b(a0,a1,c0,c1,z0,z1,m):
        if along_y: box(x+c0,y+a0,z0,x+c1,y+a1,z1,m,'bench')
        else: box(x+a0,y+c0,z0,x+a1,y+c1,z1,m,'bench')
    for c in (-.3,-.07,.16): b(-1.1,1.1,c,c+.18,.45,.52,WOOD)
    for a in (-.9,.8): b(a,a+.1,-.3,.34,0,.45,frame)
    for z in (.68,.9): b(-1.1,1.1,-.4,-.32,z,z+.16,WOOD)
    for a in (-.9,.8): b(a,a+.1,-.42,-.32,.45,1.0,frame)
for y in (-1,3.5,8): bench(-10.6,y)
for y in (0,5): bench(5.2,y,True,BRASS)
for y in (5,8):
    box(-11.6,y+3.2,0,-10.2,y+4.6,.8,WOOD,'planter')
    rod((-10.9,y+3.9,.8),(-10.9,y+3.9,1.5),.1,.08,WOOD)
    for i in range(4): rod((-10.9,y+3.9,1.2+i*.6),(-10.9,y+3.9,2.3+i*.6),.8-i*.14,.02,PINE,12,'pine')

# ---------- signs ----------
CUR='Signs'
def text(s,p,size,m,ext,rot=(math.pi/2,0,0),width=None,name='sign_text'):
    c=bpy.data.curves.new(name,'FONT'); c.body=s; c.size=size; c.extrude=ext
    c.align_x='CENTER'; c.bevel_depth=size*.008; c.space_character=1.05; c.offset=size*.012
    c.materials.append(m); o=obj(name,c); o.location=p; o.rotation_euler=rot
    if width:
        bpy.context.view_layer.update(); o.scale.x=width/o.dimensions.x
    return o
box(-31,-12,0,-13,-11.2,2.5,MARBD,'sign_wall',bev=.04)
box(-31.05,-12.05,2.5,-12.95,-11.15,2.62,MARBD,'sign_wall_cap')
text('UB CENTRAL RESIDENCE',(-22,-12.12,.8),1.6,BRASS,.09,width=16.6)
# rooftop sign on the outer side of the left tower
for y in (10,13,16,19,22): rod((-35.2,y,TOP+2.7),(-35.2,y,TOP+4.9),.07,.07,GREY)
box(-35.3,8.5,TOP+2.6,-33.8,23.5,TOP+2.8,GREY,'sign_base')
text('UB CENTRAL',(-35.4,16,TOP+3.2),2.0,SIGNR,.12,(math.pi/2,0,-math.pi/2),width=13)

# ---------- sky, sun, cameras ----------
w=bpy.data.worlds.new('Sky'); S.world=w; w.use_nodes=True; nt=w.node_tree
tc=nt.nodes.new('ShaderNodeTexCoord'); sx=nt.nodes.new('ShaderNodeSeparateXYZ')
nt.links.new(tc.outputs['Generated'],sx.inputs[0])
rp=nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(sx.outputs['Z'],rp.inputs[0])
e=rp.color_ramp.elements; e[0].position=0; e[0].color=lin((196,220,245)); e[1].position=.35; e[1].color=lin((76,150,230))
n=e.new(.9); n.color=lin((28,96,196))
bg=nt.nodes['Background']; nt.links.new(rp.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=.95
su=bpy.data.lights.new('Sun','SUN'); su.energy=3.6; su.angle=math.radians(.6); su.color=(1,.93,.82)
CUR='Cameras'; o=obj('Sun',su); o.rotation_euler=(math.radians(52),0,math.radians(32))
def cam(name,p,t,lens,shift=0):
    c=bpy.data.cameras.new(name); c.lens=lens; c.shift_y=shift; o=obj(name,c); o.location=p
    o.rotation_euler=(Vector(t)-Vector(p)).to_track_quat('-Z','Y').to_euler(); return o
S.camera=cam('Cam_Front',(3,-112,7),(0,0,7),40,.25)
cam('Cam_Courtyard',(0,-40,27),(0,9,10),37)
cam('Cam_Entrance_Low',(-28,-40,1.8),(-4,8,21),22)
S.render.engine='CYCLES'; S.cycles.samples=48; S.cycles.use_denoising=True; S.cycles.max_bounces=5
S.render.resolution_x=1600; S.render.resolution_y=1200
S.view_settings.view_transform='Standard'
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(HERE/'UB_Central_Residence.blend'),compress=True)
