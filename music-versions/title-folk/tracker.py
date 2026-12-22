# A small offline tracker: the folk melody Korobeiniki in an original Amiga-style arrangement.
import numpy as np, subprocess
SR=48000; BPM=125; Q=60/BPM; BARS=40; N=round(BARS*4*Q*SR); rng=np.random.default_rng(7)
L=np.zeros(N); R=np.zeros(N); EL=np.zeros(N); ER=np.zeros(N)
NOTE={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def midi(n): return 12*(int(n[-1])+1)+NOTE[n[0]]+n.count('#')
def hz(m): return 440*2**((m-69)/12)
def crush(x,bits=7,hold=2): # 8-bit sample grit
    y=np.repeat(x[::hold],hold)[:len(x)]; return np.round(y*2**bits)/2**bits
def pulse(ph,w): # band-limited enough after the lowpass
    return np.where(ph%1<w,1.0,-1.0)
def low(x,fc):
    F=np.fft.rfft(x,len(x)+4096); f=np.fft.rfftfreq(len(x)+4096,1/SR); return np.fft.irfft(F/np.sqrt(1+(f/fc)**6),len(x)+4096)[:len(x)]
def put(x,beat,gain,pan=0,echo=0):
    i=int(round(beat*Q*SR)); idx=(i+np.arange(len(x)))%N # wraps, so tails ring over the loop point
    l,r=np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)
    np.add.at(L,idx,x*gain*l); np.add.at(R,idx,x*gain*r)
    if echo: np.add.at(EL,idx,x*gain*l*echo); np.add.at(ER,idx,x*gain*r*echo)
def env(n,a,d,s,rel):
    t=np.arange(n)/SR; e=np.minimum(1,t/a)*(s+(1-s)*np.exp(-t/d)); k=int(rel*SR); e[-k:]*=np.linspace(1,0,k); return e
def lead(m,beats,vib=1,glide=None,width=.25,bright=5200):
    n=int(beats*Q*SR*.94)+int(.03*SR); t=np.arange(n)/SR
    p=np.full(n,float(m)); 
    if glide is not None: p=m+(glide-m)*np.exp(-t/.022)
    p+=vib*.22*np.sin(2*np.pi*5.8*t)*np.clip((t-.16)/.15,0,1)
    ph=np.cumsum(hz(p))/SR; w=width+.1*np.sin(2*np.pi*.7*t)
    x=.6*pulse(ph,w)+.4*pulse(ph*1.004+.3,.5); return crush(low(x,bright)*env(n,.004,.18,.62,.03))
def pluck(m,beats,fc=3800):
    n=int(max(.12,beats*Q)*SR); t=np.arange(n)/SR; ph=hz(m)*t
    return crush(low(2*(ph%1)-1,fc)*np.exp(-t/.11)*env(n,.002,1,1,.02))
def bass(m,beats):
    n=int(beats*Q*SR*.9); t=np.arange(n)/SR; ph=hz(m)*t
    return crush(low(.6*(2*(ph%1)-1)+.6*np.sin(2*np.pi*ph),1100)*env(n,.003,.12,.55,.02))
def kick():
    t=np.arange(int(.22*SR))/SR; return np.sin(2*np.pi*(48*t+ 130*.03*(1-np.exp(-t/.03))))*np.exp(-t/.09)
def snare():
    t=np.arange(int(.2*SR))/SR; nz=rng.uniform(-1,1,len(t)); return crush((nz-low(nz,900))*np.exp(-t/.055)*.8+np.sin(2*np.pi*190*t)*np.exp(-t/.04)*.7,5,3)
def hat(o=False):
    t=np.arange(int((.16 if o else .05)*SR))/SR; nz=rng.uniform(-1,1,len(t)); return (nz-low(nz,7000))*np.exp(-t/(.06 if o else .014))
def pad(ms,beats):
    n=int(beats*Q*SR); t=np.arange(n)/SR; x=sum((2*((hz(m)*d*t+k*.37)%1)-1) for k,m in enumerate(ms) for d in(.996,1.004)); return low(x/len(ms)/2,1500)*env(n,.08,1,1,.08)

# The folk melody, (note, beats). None is a rest.
A=[('E5',1),('B4',.5),('C5',.5),('D5',1),('C5',.5),('B4',.5), ('A4',1),('A4',.5),('C5',.5),('E5',1),('D5',.5),('C5',.5),
   ('B4',1.5),('C5',.5),('D5',1),('E5',1), ('C5',1),('A4',1),('A4',1),(None,1),
   (None,.5),('D5',1),('F5',.5),('A5',1),('G5',.5),('F5',.5), ('E5',1.5),('C5',.5),('E5',1),('D5',.5),('C5',.5),
   ('B4',1),('B4',.5),('C5',.5),('D5',1),('E5',1), ('C5',1),('A4',1),('A4',1),(None,1)]
AC=['E','Am','E','Am','Dm','C','E','Am']
# Original middle section, written for this game: it climbs, then falls back to the dominant.
B=[('A4',.5),('C5',.5),('F5',1.5),('E5',.5),('C5',1), ('D5',.5),('G5',.5),('B5',1.5),('A5',.5),('G5',1),
   ('G5',1),('E5',.5),('C5',.5),('E5',1),('G5',1), ('A5',1.5),('G5',.5),('E5',2),
   ('F5',.5),('E5',.5),('D5',1),('A5',1),('F5',1), ('E5',.5),('D5',.5),('C5',1),('A4',1),('C5',1),
   ('B4',.5),('D5',.5),('F5',.5),('G#5',.5),('B5',1),('G#5',1), ('E5',1),('E5',.5),('D5',.5),('C5',.5),('B4',.5),('G#4',1)]
BC=['F','G','C','Am','Dm','Am','E','E']
CH={'Am':(57,60,64),'E':(56,59,64),'Dm':(57,62,65),'C':(55,60,64),'F':(57,60,65),'G':(55,59,62)}
ROOT={'Am':33,'E':28,'Dm':38,'C':36,'F':29,'G':31}
assert sum(b for _,b in A)==32 and sum(b for _,b in B)==32
sections=[('A',AC,dict(drums=0,arp=1,bass=1,har=0,oct=0)),('A',AC,dict(drums=2,arp=1,bass=2,har=1,oct=0)),('B',BC,dict(drums=2,arp=2,bass=2,har=0,oct=0,pad=1)),
          ('A',AC,dict(drums=2,arp=2,bass=2,har=1,oct=12,pad=1)),('B',BC,dict(drums=2,arp=2,bass=2,har=1,oct=0,pad=1))]
for si,(name,chords,o) in enumerate(sections):
    s0=si*32; prev=None; at=s0
    for note,b in (A if name=='A' else B):
        if note:
            m=midi(note); put(lead(m,b,glide=prev if b>=1 and prev and abs(prev-m)<6 else None),at,.23,-.12,.42)
            if o['oct']: put(lead(m+12,b,width=.5,bright=7000),at,.075,.35,.4)
            if o['har']:
                ch=chords[int((at-s0)//4)]; pcs={c%12 for c in CH[ch]}; h=next(m-d for d in range(3,10) if (m-d)%12 in pcs); put(lead(h,b,width=.5,bright=3200),at,.1,.45,.3)
            prev=m
        at+=b
    for bar,ch in enumerate(chords):
        b0=s0+bar*4; tri=CH[ch]; r=ROOT[ch]
        for k in range(8): # folk oom-pah: root on the beat, octave after it
            if o['bass']==1 and k%2: continue
            m=(r if k%4<2 else r+7)+(12 if k%2 else 0); put(bass(m+(0 if m>=33 else 12) if o['bass']==1 else m+12*(m<30),.5),b0+k*.5,.34)
        for k in range(16): # chip arpeggio, one fast voice
            if o['arp']==1 and k%4 in(0,1): continue
            m=(tri+(tri[0]+12,))[k%4 if name=='A' else (3-k%4)]+12; put(pluck(m,.25),b0+k*.25,.085 if o['arp']==1 else .075,.6*np.sin(k*.9+bar),.5)
        if o.get('pad'): put(pad(tri,4),b0,.07)
        if o['drums']:
            fill=bar==7
            for k in(0,2): put(kick(),b0+k,.6)
            if bar%2: put(kick(),b0+2.5,.45)
            for k in(1,3): put(snare(),b0+k,.34,.05)
            if fill:
                for k in(3.25,3.5,3.75): put(snare(),b0+k,.2+.05*(k-3)*4,.2)
            for k in range(8): put(hat(k%4==3),b0+k*.5+.0,.1 if k%2 else .06,-.3)
        else:
            for k in range(8): put(hat(),b0+k*.5,.05 if k%2 else .025,-.3)
            if bar==7:
                for k in range(4): put(snare(),b0+3+k*.25,.12+.06*k)
# Ping-pong echo, wrapped around the loop.
d=round(.75*Q*SR); a,b=EL+ER,None; e=a/2
for k in range(1,6):
    w=np.roll(e,d*k)*.62**k
    if k%2: L+=w
    else: R+=w
x=np.stack([L,R],1); x/=np.sqrt((x**2).mean())/.16; x=np.tanh(x*1.05)/1.05
roll=int(.1*SR); out=np.concatenate([x[-roll:],x,x[:roll]]); print('seconds',N/SR,'peak %.2f'%np.abs(out).max())
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','libmp3lame','-b:a','160k','tracker.mp3'],input=out.astype(np.float32).tobytes(),check=True)
