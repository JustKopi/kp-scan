import random, json, math, os
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageEnhance
import numpy as np
R=random.Random(7)
OUT='/home/claude/synth'
os.makedirs(OUT+'/cards',exist_ok=True); os.makedirs(OUT+'/photos',exist_ok=True)
W,H=372,520
PALETTES={'Fury':[(200,50,50),(250,140,60)],'Calm':[(40,160,120),(160,230,200)],'Mind':[(60,90,200),(150,190,255)],
'Body':[(220,120,40),(250,210,120)],'Chaos':[(130,40,160),(220,120,240)],'Order':[(200,180,60),(255,245,170)]}
try: FONT=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',22); SMALL=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',13)
except: FONT=SMALL=ImageFont.load_default()
WORDS='blade storm rune shield fire spirit winter shadow ancient guardian spark river iron dawn void hunter'.split()
def art(w,h,dom,seed):
    r=random.Random(seed); a,b=PALETTES[dom]
    im=Image.new('RGB',(w,h)); px=np.zeros((h,w,3),np.float32)
    t=np.linspace(0,1,h)[:,None,None]; ang=r.random()
    c1=np.array(a)*r.uniform(.5,1.1); c2=np.array(b)*r.uniform(.5,1.1)
    px[:]=c1*(1-t)+c2*t
    im=Image.fromarray(np.clip(px,0,255).astype('uint8'))
    d=ImageDraw.Draw(im)
    for _ in range(r.randint(5,14)):
        col=tuple(int(x) for x in np.clip(np.array(r.choice([a,b,(r.randint(0,255),r.randint(0,255),r.randint(0,255))]))*r.uniform(.3,1.3),0,255))
        x,y=r.uniform(-.2,1)*w,r.uniform(-.2,1)*h; s=r.uniform(.1,.6)*w
        if r.random()<.5: d.ellipse([x,y,x+s,y+s*r.uniform(.5,1.5)],fill=col)
        else: d.polygon([(x+r.uniform(-s,s),y+r.uniform(-s,s)) for _ in range(r.randint(3,6))],fill=col)
    im=im.filter(ImageFilter.GaussianBlur(r.uniform(1,4)))
    d=ImageDraw.Draw(im)
    for _ in range(r.randint(2,6)):
        col=(r.randint(0,255),)*3 if r.random()<.3 else tuple(r.randint(0,255) for _ in range(3))
        x,y=r.uniform(0,w),r.uniform(0,h); d.line([(x,y),(x+r.uniform(-80,80),y+r.uniform(-80,80))],fill=col,width=r.randint(2,9))
    return im
def card(code,name,dom,seed,stamp=False,landscape=False):
    w,h=(H,W) if landscape else (W,H)
    im=Image.new('RGB',(w,h),(20,20,26)); d=ImageDraw.Draw(im)
    if landscape:
        im.paste(art(w-24,h-24,dom,seed),(12,12)); d=ImageDraw.Draw(im)
        d.rectangle([12,h-70,w-12,h-12],fill=(235,225,200)); d.text((24,h-62),name,fill=(20,20,20),font=FONT)
    else:
        im.paste(art(w-24,int(h*.56),dom,seed),(12,12))
        d.rectangle([12,int(h*.56)+12,w-12,int(h*.56)+46],fill=tuple(PALETTES[dom][0])); d.text((22,int(h*.56)+16),name,fill=(255,255,255),font=FONT)
        d.rectangle([12,int(h*.56)+52,w-12,h-36],fill=(236,228,210))
        r=random.Random(seed+1)
        for i in range(4): d.text((22,int(h*.56)+60+i*22),' '.join(r.choice(WORDS) for _ in range(5)),fill=(40,40,40),font=SMALL)
        d.ellipse([20,20,64,64],fill=(30,30,40),outline=(240,220,150),width=3); d.text((35,30),str(r.randint(1,9)),fill=(255,255,255),font=FONT)
        d.text((20,h-28),code+'/166',fill=(220,220,220),font=SMALL)
    if stamp: d.ellipse([w-70,int(h*.4),w-24,int(h*.4)+46],fill=(250,210,60)); d.text((w-60,int(h*.4)+12),'P',fill=(0,0,0),font=FONT)
    return im
rows=[]; cards={}
doms=list(PALETTES)
for i in range(1,401):
    code=f'SYN-{i:03d}'; dom=doms[i%6]; name=' '.join(R.choice(WORDS).title() for _ in range(2))
    cards[code]=card(code,name,dom,i*13,landscape=(i>390)); rows.append(dict(id=code,name=name,dom=dom,seed=i*13,landscape=i>390))
# promo variants: identical art with stamp
for i in range(1,6):
    base=rows[i-1]; code=base['id']+'-P'; cards[code]=card(base['id'],base['name'],base['dom'],base['seed'],stamp=True); rows.append(dict(base,id=code))
# alt arts: same name, new art
for i in range(6,16):
    base=rows[i-1]; code=base['id']+'a'; cards[code]=card(base['id'],base['name'],base['dom'],base['seed']+99991); rows.append(dict(base,id=code,seed=base['seed']+99991))
catalog=[]
for r_ in rows:
    cards[r_['id']].save(f"{OUT}/cards/{r_['id']}.webp",quality=88)
    catalog.append(dict(id=r_['id'],name=r_['name'],type=['Battlefield'] if r_['landscape'] else ['Unit'],supertype=None,color=[r_['dom']],
        rarity='Common',effect='Test text',image=f"https://static.dotgg.gg/riftbound/cards/{r_['id']}.webp",cmid=str(900000+len(catalog)),cmurl='',hasNormal='1',hasFoil='1'))
json.dump(catalog,open(OUT+'/catalog.json','w'))

def background(w,h,r):
    base=np.array([r.randint(40,160),r.randint(30,130),r.randint(20,110)],np.float32)
    noise=np.array(Image.effect_noise((w//8,h//8),r.uniform(20,60)).resize((w,h),Image.BILINEAR),np.float32)[...,None]/255
    return Image.fromarray(np.clip(base*(0.6+0.8*noise),0,255).astype('uint8'))
def foil_overlay(im,r,phase):
    a=np.array(im,np.float32); h,w,_=a.shape
    yy,xx=np.mgrid[0:h,0:w]; t=(xx*math.cos(phase)+yy*math.sin(phase))/60+phase*3
    rainbow=np.stack([np.sin(t)*.5+.5,np.sin(t+2.1)*.5+.5,np.sin(t+4.2)*.5+.5],-1)*255
    return Image.fromarray(np.clip(a*.72+rainbow*.38,0,255).astype('uint8'))
def find_coeffs(pa,pb):
    m=[]
    for p1,p2 in zip(pa,pb):
        m.append([p1[0],p1[1],1,0,0,0,-p2[0]*p1[0],-p2[0]*p1[1]]); m.append([0,0,0,p1[0],p1[1],1,-p2[1]*p1[0],-p2[1]*p1[1]])
    A=np.array(m,float); B=np.array(pb).reshape(8); return np.linalg.solve(A,B).tolist()
VW,VH=720,1280
GUIDE=dict(w=int(VW*0.78)); GUIDE['h']=int(GUIDE['w']/(744/1039)); GUIDE['x']=(VW-GUIDE['w'])//2; GUIDE['y']=(VH-GUIDE['h'])//2
def photo(code,r,foil=False,phase=0.0,difficulty=1.0,jitter=None):
    im=cards[code]
    if im.width>im.height: im=im.rotate(90,expand=True)  # user holds battlefield upright in portrait guide? assume rotated
    if foil: im=foil_overlay(im,r,phase)
    bg=background(VW,VH,r)
    j=jitter or {}
    s=j.get('s',r.uniform(.9,1.08)**difficulty); cx=VW/2+j.get('dx',r.uniform(-.05,.05)*difficulty)*GUIDE['w']; cy=VH/2+j.get('dy',r.uniform(-.05,.05)*difficulty)*GUIDE['h']
    w,h=GUIDE['w']*s,GUIDE['h']*s; rot=math.radians(j.get('rot',r.uniform(-5,5)*difficulty))
    tilt=r.uniform(-.06,.06)*difficulty
    pts=[(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]
    dst=[]
    for k,(x,y) in enumerate(pts):
        x*= (1+tilt) if y<0 else (1-tilt)
        dst.append((cx+x*math.cos(rot)-y*math.sin(rot), cy+x*math.sin(rot)+y*math.cos(rot)))
    coeffs=find_coeffs(dst,[(0,0),(im.width,0),(im.width,im.height),(0,im.height)])
    warped=im.transform((VW,VH),Image.PERSPECTIVE,coeffs,Image.BICUBIC)
    mask=Image.new('L',im.size,255).transform((VW,VH),Image.PERSPECTIVE,coeffs,Image.BICUBIC)
    bg.paste(warped,(0,0),mask)
    a=np.array(bg,np.float32)
    yy,xx=np.mgrid[0:VH,0:VW]
    light=r.uniform(.55,1.15)+r.uniform(-.3,.3)*(xx/VW-.5)+r.uniform(-.3,.3)*(yy/VH-.5)
    cast=np.array([r.uniform(.85,1.15),1,r.uniform(.8,1.15)])
    a=a*light[...,None]*cast
    if r.random()<.35*difficulty:
        gx,gy=r.uniform(0,VW),r.uniform(0,VH); a+=np.exp(-((xx-gx)**2+(yy-gy)**2)/(2*r.uniform(30,90)**2))[...,None]*r.uniform(60,160)
    a+=np.random.default_rng(r.randint(0,1<<30)).normal(0,r.uniform(2,7),a.shape)
    out=Image.fromarray(np.clip(a,0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(r.uniform(0,1.4)*difficulty))
    return out
if __name__=='__main__':
    labels=[]
    codes=list(cards)
    for n in range(300):
        code=R.choice(codes); foil=R.random()<.3
        p=photo(code,R,foil=foil,phase=R.uniform(0,6))
        f=f'p{n:03d}.jpg'; p.save(f'{OUT}/photos/{f}',quality=72); labels.append(dict(file=f,code=code,foil=foil))
    json.dump(dict(labels=labels,guide=GUIDE,video=[VW,VH]),open(OUT+'/photos/labels.json','w'))
    print(len(cards),'cards',len(labels),'photos',GUIDE)
