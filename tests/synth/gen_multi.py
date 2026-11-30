import sys,json,random,math
sys.argv=['x']; exec(open('/home/claude/synth/gen.py').read().split("if __name__=='__main__':")[0])
import os; os.makedirs(OUT+'/multi',exist_ok=True)
R2=random.Random(11); labels=[]
codes=[c for c in cards if cards[c].width<cards[c].height]
for n in range(12):
    TW,TH=1600,1200
    bg=background(TW,TH,R2); placed=[]; items=[]
    k=R2.randint(5,9); tries=0
    while len(items)<k and tries<500:
        tries+=1; code=R2.choice(codes); im=cards[code]
        if R2.random()<.3: im=foil_overlay(im,R2,R2.uniform(0,6))
        s=R2.uniform(.48,.6); im2=im.resize((int(im.width*s),int(im.height*s)))
        ang=R2.choice([R2.uniform(-12,12),180+R2.uniform(-12,12),90+R2.uniform(-10,10)])
        rot=im2.convert('RGBA').rotate(ang,expand=True,resample=Image.BICUBIC)
        x,y=R2.randint(10,TW-rot.width-10),R2.randint(10,TH-rot.height-10)
        box=(x-12,y-12,x+rot.width+12,y+rot.height+12)
        if any(not(box[2]<b[0] or box[0]>b[2] or box[3]<b[1] or box[1]>b[3]) for b in placed): continue
        placed.append(box); bg.paste(rot,(x,y),rot); items.append(dict(code=code,center=[x+rot.width/2,y+rot.height/2]))
    a=np.array(bg,np.float32); yy,xx=np.mgrid[0:TH,0:TW]
    a*= (R2.uniform(.7,1.1)+R2.uniform(-.25,.25)*(xx/TW-.5))[...,None]
    a+=np.random.default_rng(n).normal(0,4,a.shape)
    Image.fromarray(np.clip(a,0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(.8)).save(f'{OUT}/multi/m{n:02d}.jpg',quality=78)
    labels.append(dict(file=f'm{n:02d}.jpg',items=items))
json.dump(labels,open(OUT+'/multi/labels.json','w')); print('ok',sum(len(l['items']) for l in labels))
