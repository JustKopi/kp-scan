import sys,json,random,math,subprocess
exec(open('/home/claude/synth/gen.py').read().split("if __name__=='__main__':")[0])
VW,VH=540,960
GUIDE=dict(w=454,h=634); GUIDE['x']=(VW-GUIDE['w'])//2; GUIDE['y']=(VH-GUIDE['h'])//2
FPS=15
seq=[('SYN-020',False),('SYN-021',False),('SYN-021',False),('SYN-150',True),('SYN-003',False),('SYN-395',False),('SYN-222',False),('SYN-007a',False),('SYN-300',True),('SYN-111',False),('SYN-001-P',False),('SYN-333',False)]
frames=[]
R0=random.Random(3)
def bg_frame(seed):
    return background(VW,VH,random.Random(seed))
for k in range(FPS): frames.append(bg_frame(999))
for i,(code,foil) in enumerate(seq):
    base=dict(s=R0.uniform(.94,1.04),dx=R0.uniform(-.03,.03),dy=R0.uniform(-.03,.03),rot=R0.uniform(-3,3))
    for f in range(int(FPS*1.2)):
        j=dict(s=base['s']+.01*math.sin(f/3),dx=base['dx']+.006*math.sin(f/2),dy=base['dy']+.006*math.cos(f/2.5),rot=base['rot']+.6*math.sin(f/4))
        frames.append(photo(code,random.Random(100+i),foil=foil,phase=f*0.25,difficulty=0.7,jitter=j))
    for f in range(int(FPS*0.45)): frames.append(bg_frame(500+i))
p=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{VW}x{VH}','-r',str(FPS),'-i','-','-pix_fmt','yuv420p','/home/claude/synth/scan.y4m'],stdin=subprocess.PIPE)
for fr in frames: p.stdin.write(fr.convert('RGB').tobytes())
p.stdin.close(); p.wait()
json.dump(dict(sequence=[c for c,_ in seq],foil=[f for _,f in seq],seconds=len(frames)/FPS),open('/home/claude/synth/video.json','w'))
print(len(frames),'frames',len(frames)/FPS,'s')
