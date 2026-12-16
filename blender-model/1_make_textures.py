import numpy as np, cv2
from pathlib import Path
HERE=Path(__file__).resolve().parent
U=str(HERE/'photos')+'/'
(HERE/'tex').mkdir(exist_ok=True)
p4=cv2.imread(U+'04_courtyard_drone.png'); p3=cv2.imread(U+'03_sign_wall.png')
def save(n,im): cv2.imwrite(str(HERE/'tex'/(n+'.png')),im)
rng=np.random.default_rng(3)
def noise(h,w,s,a):
    n=cv2.resize(rng.standard_normal((h//s+1,w//s+1)).astype(np.float32),(w,h),interpolation=cv2.INTER_CUBIC)
    return n[...,None]*a
def tiles(w,h,tw,th,col,joint,var,off=False,grain=4):
    im=np.zeros((h,w,3),np.float32)
    for j,y in enumerate(range(0,h,th)):
        o=(tw//2 if off and j%2 else 0)
        for x in range(-o,w,tw):
            c=np.array(col[::-1],np.float32)+rng.normal(0,var)
            im[y:y+th,max(x,0):x+tw]=c
        im[y:y+2]=joint[::-1]
        for x in range(-o,w,tw):
            if x>=0: im[y:y+th,x:x+2]=joint[::-1]
    im+=noise(h,w,2,grain)+noise(h,w,32,3)
    return np.clip(im,0,255).astype(np.uint8)
# 4.8 x 3.3 m stone cladding
save('stone',tiles(768,528,128,88,(216,206,188),(176,168,154),3.5))
save('paving',tiles(512,512,64,64,(184,164,134),(128,112,94),12,True,8))
save('deck',tiles(512,512,512,32,(142,78,58),(84,46,36),9,False,6))
save('asphalt',tiles(512,512,512,512,(122,120,116),(122,120,116),0,False,7))
save('grass',np.clip(np.array((52,112,100),np.float32)+noise(512,512,2,18)+noise(512,512,24,14),0,255).astype(np.uint8))
# from the photos
def rect(img,pts,w,h):
    M=cv2.getPerspectiveTransform(np.float32(pts),np.float32([[0,0],[w,0],[w,h],[0,h]]))
    return cv2.warpPerspective(img,M,(w,h),flags=cv2.INTER_CUBIC)
# curtain wall: two floors between dark floor bands
save('curtain',rect(p4,[(383,166),(975,166),(975,345),(383,345)],1184,358))
# veined marble in slabs (replaces the mirrored crops), colours taken from the photos
def marble(img,x0,y0,x1,y1,seed):
    px=img[y0:y1,x0:x1].reshape(-1,3).astype(np.float32)
    px=px[np.argsort(px.sum(1))]; q=[px[int(len(px)*f)] for f in (.08,.5,.92)]
    r=np.random.default_rng(seed); n=1024
    def fb(s): return cv2.resize(r.standard_normal((n//s+1,n//s+1)).astype(np.float32),(n,n),interpolation=cv2.INTER_CUBIC)
    yy,xx=np.mgrid[0:n,0:n].astype(np.float32); out=np.zeros((n,n,3),np.float32)
    for j in range(2):
        for i in range(3):
            w=fb(128)*1.6+fb(32)*.5+fb(8)*.12
            a=r.uniform(.4,1.2)
            v=np.sin((xx*np.cos(a)+yy*np.sin(a))/60+w*3)
            t=np.clip(.55+.3*fb(64)-.75*np.exp(-(v*v)/.04)+.35*np.exp(-((v-.7)**2)/.02)+.07*fb(3),0,1)[...,None]
            c=np.where(t<.5,q[0]+(q[1]-q[0])*t*2,q[1]+(q[2]-q[1])*(t-.5)*2)
            sl=(slice(j*512,(j+1)*512),slice(i*342,min((i+1)*342,n))); out[sl]=c[sl]
    out[::512]=out[::512]*.6; out[:,::342]*=.6
    return np.clip(out,0,255).astype(np.uint8)
save('marble',marble(p4,660,590,750,690,1))
save('marble_dark',marble(p3,30,590,110,700,2))
