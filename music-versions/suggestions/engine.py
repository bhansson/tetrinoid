# Offline Amiga-style tracker used for the game music suggestions. render(song, path) writes one looping mp3.
import numpy as np, subprocess
from functools import lru_cache
SR=48000
NOTE={'C':0,'D':2,'E':4,'F':5,'G':7,'A':9,'B':11}
def midi(n): return 12*(int(n[-1])+1)+NOTE[n[0]]+n.count('#')-n[1:].count('b')
def hz(m): return 440*2**((np.asarray(m)-69)/12)
def filt(x,lo=None,hi=None,res=0):
    n=len(x)+4096; F=np.fft.rfft(x,n); f=np.fft.rfftfreq(n,1/SR); g=np.ones(len(f))
    if hi: g=g/np.sqrt(1+(f/hi)**6)+res*np.exp(-((f-hi)/(hi*.18))**2)
    if lo: g=g*(f/lo)**2/np.sqrt(1+(f/lo)**4)
    return np.fft.irfft(F*g,n)[:len(x)]
def crush(x,bits=8,hold=2): return np.round(np.repeat(x[::hold],hold)[:len(x)]*2**bits)/2**bits
def env(n,a,d,s,rel):
    t=np.arange(n)/SR; e=np.minimum(1,t/a)*(s+(1-s)*np.exp(-t/d)); k=min(n,int(rel*SR)); e[-k:]*=np.linspace(1,0,k); return e
def noise(sec,seed=1): return np.random.default_rng(seed).uniform(-1,1,int(sec*SR))
saw=lambda ph:2*(ph%1)-1
pul=lambda ph,w:np.where(ph%1<w,1.,-1.)-(2*w-1)

def lead(kind,m,sec,prev):
    n=int(sec*SR*.95)+int(.04*SR); t=np.arange(n)/SR
    p=np.full(n,float(m))
    if prev is not None: p+=(prev-m)*np.exp(-t/.028)
    p+=.28*np.sin(2*np.pi*5.6*t)*np.clip((t-.2)/.2,0,1)
    ph=np.cumsum(hz(p))/SR
    if kind=='brass': x=.4*saw(ph)+.35*saw(ph*1.005+.3)+.25*pul(ph*.997,.3); x=filt(x,hi=4800)+.35*filt(x,lo=1800,hi=7500)*np.exp(-t/.09); e=env(n,.012,.25,.7,.05)
    elif kind=='sync': k=2.2+.9*np.exp(-t/.16); x=.55*saw((ph%1)*k)+.45*pul(ph,.5); x=filt(x,hi=5200); e=env(n,.004,.2,.65,.03)
    elif kind=='glass': x=.5*pul(ph,.5)+.35*np.sin(2*np.pi*ph)+.2*np.sin(4*np.pi*ph)*np.exp(-t/.3); x=filt(x,hi=3000); e=env(n,.02,.5,.7,.09)
    else: x=.6*pul(ph,.18+.1*np.sin(2*np.pi*.9*t))+.4*saw(ph*1.003); x=filt(x,hi=4200,res=.3); e=env(n,.006,.16,.6,.03)
    return crush(x*e)
@lru_cache(None)
def bass(kind,m,sec):
    n=int(sec*SR); t=np.arange(n)/SR; ph=hz(m)*t
    if kind=='slap': x=filt(saw(ph)+.5*pul(ph,.3),hi=900)+.6*filt(saw(ph),lo=900,hi=4200)*np.exp(-t/.03)+.6*np.sin(2*np.pi*ph); e=env(n,.002,.14,.35,.015)
    else: x=filt(.7*saw(ph)+.4*saw(ph*1.006),hi=1300,res=.5)+.55*np.sin(2*np.pi*ph)+.25*filt(saw(ph),lo=1000,hi=3000)*np.exp(-t/.025); e=env(n,.002,.09,.5,.012)
    return crush(x*e)*.7
@lru_cache(None)
def pluck(m,sec,hi):
    n=int(max(.14,sec)*SR); t=np.arange(n)/SR; ph=hz(m)*t
    return crush(filt(.6*saw(ph)+.4*pul(ph,.25),hi=hi)*np.exp(-t/.1)*env(n,.002,1,1,.02))
@lru_cache(None)
def chip(ms,sec): # a whole chord on one voice, one note per 50 Hz tick
    n=int(sec*SR); t=np.arange(n)/SR; tick=(t*50).astype(int)%len(ms); ph=np.cumsum(hz(np.array(ms)[tick]))/SR
    return crush(filt(pul(ph,.25),hi=5200)*env(n,.002,.09,.35,.02))
@lru_cache(None)
def pad(ms,sec,side): # strings that open up, different detune per side
    n=int(sec*SR); t=np.arange(n)/SR
    x=sum(saw(hz(m)*d*t+k*.37+side*.21) for k,m in enumerate(ms) for d in(.9945,1.0+.0012*side,1.0062))/len(ms)/2.2
    dark,open_=filt(x,lo=180,hi=900),filt(x,lo=180,hi=3400); mix=np.linspace(.1,.75,n); return (dark*(1-mix)+open_*mix)*env(n,.1,1,1,.12)
@lru_cache(None)
def hit(ms,sec=.42): # orchestra stab
    n=int(sec*SR); t=np.arange(n)/SR; x=sum(saw(hz(m+o)*d*t) for m in ms for o in(-12,0,12) for d in(.996,1.004))/len(ms)/3
    return crush(filt(x,hi=4200)*np.exp(-t/.13)*env(n,.002,1,1,.04)+.15*filt(noise(sec),hi=3500)[:n]*np.exp(-t/.03),7,3)
@lru_cache(None)
def drum(k,v=0):
    if k=='kick': t=np.arange(int(.26*SR))/SR; return np.tanh(1.7*np.sin(2*np.pi*(46*t+4.6*(1-np.exp(-t/.028))))*np.exp(-t/.1))+.2*filt(noise(.26),lo=2500)*np.exp(-t/.004)
    if k=='snare': # gated reverb: a loud body, then a flat tail that is cut off
        t=np.arange(int(.27*SR))/SR; z=noise(.27,3); gate=np.where(t<.19,1,np.exp(-(t-.19)/.012))
        return crush(filt(z,lo=1200,hi=9000)*np.exp(-t/.05)*.8+filt(z,lo=350,hi=4200)*.33*gate+.75*np.sin(2*np.pi*(185*t+1.2*(1-np.exp(-t/.02))))*np.exp(-t/.05),6,2)
    if k=='hat': t=np.arange(int(.06*SR))/SR; return filt(noise(.06,4+v),lo=7000)*np.exp(-t/.015)
    if k=='open': t=np.arange(int(.22*SR))/SR; return filt(noise(.22,9),lo=6000)*np.exp(-t/.075)
    if k=='crash': t=np.arange(int(1.6*SR))/SR; return filt(noise(1.6,11),lo=3500)*np.exp(-t/.42)
    t=np.arange(int(.3*SR))/SR; f=[190,150,115,88][v]; return crush(np.sin(2*np.pi*(f*t+f*.02*(1-np.exp(-t/.05))))*np.exp(-t/.11)+.2*filt(noise(.3,6),hi=2500)*np.exp(-t/.03),6,2)

def render(song,path,loops=1):
    Q=60/song['bpm']; bars=len(song['bars']); N=round(bars*4*Q*SR)
    bus={k:np.zeros((2,N)) for k in('lead','bass','arp','pad','drum','echo')}
    def put(x,beat,gain,pan=0,echo=0,to='lead'):
        idx=(int(round(beat*Q*SR))+np.arange(len(x)))%N # wraps, so tails ring over the loop point
        for ch,g in enumerate((np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4))):
            np.add.at(bus[to][ch],idx,x*gain*g)
            if echo: np.add.at(bus['echo'][ch],idx,x*gain*g*echo)
    CH=song['chords']; prev=None; at=0
    for bi,bar in enumerate(song['bars']):
        b0=bi*4; root,tri=CH[bar['c']]; o={**song['base'],**bar}; assert abs(sum(b for _,b in o.get('mel',[]))-(4 if o.get('mel') else 0))<1e-9,(bi,o['mel'])
        at=b0
        for name,b in o.get('mel',[]):
            if name:
                m=midi(name); glide=prev if prev and abs(prev-m)<=7 and b>=.5 else None
                put(lead(song['lead'],m,b*Q,glide),at,.27,-.08,.38)
                if o.get('oct'): put(lead('glass',m+12,b*Q,None),at,.07,.4,.3)
                if o.get('har') and b>=.5:
                    pcs={c%12 for c in tri}; h=next(m-d for d in range(3,11) if (m-d)%12 in pcs); put(lead(song['lead'],h,b*Q,None),at,.105,.45,.25)
                prev=m
            else: prev=None
            at+=b
        for k,step in enumerate(song['bassline'][o.get('bl',0)]):
            if step is not None: put(bass(song['bass'],root+step,Q*.25*o.get('blen',.95)),b0+k*.25,.5 if k%4==0 else .42,0,0,'bass')
        if o.get('arp'):
            t4=tuple(tri)+(tri[0]+12,)
            for k in range(16):
                shape=[[0,1,2,3],[3,2,1,2],[0,2,1,3]][o['arp']-1]; put(pluck(t4[shape[k%4]]+12*(1+(k//8 if o['arp']==2 else 0)),Q*.25,4200),b0+k*.25,.1,.65*np.sin(k*.8+bi),.45,'arp')
        for k in o.get('chip',[]): put(chip(tuple(m+12 for m in tri),Q*.7),b0+k,.12,.3 if int(k*2)%2 else -.3,.35,'arp')
        for k in o.get('hits',[]): put(hit(tuple(tri)),b0+k,.34,0,.2,'arp')
        if o.get('pad'):
            for ch,side in((-1,-1),(1,1)): put(pad(tuple(tri),4*Q,side),b0,.24*o['pad'],ch,0,'pad')
        if o.get('crash'): put(drum('crash'),b0,.2,.25,0,'drum')
        for d in o.get('drums',''),:
            if not d: continue
            kick,snare,hats=song['kit'][d]
            for k in kick: put(drum('kick'),b0+k,.62,0,0,'drum')
            for k in snare:
                if o.get('fill') and k>=3: continue
                put(drum('snare'),b0+k,.5,.04,0,'drum')
            for k in range(16):
                c=hats[k%len(hats)]
                if c=='x': put(drum('hat',k%3),b0+k*.25,.13 if k%4 else .09,-.3,0,'drum')
                if c=='o': put(drum('open'),b0+k*.25,.12,-.3,0,'drum')
        if o.get('fill')==1:
            for i,k in enumerate((3,3.25,3.5,3.75)): put(drum('snare'),b0+k,.3+.07*i,.1,0,'drum')
        if o.get('fill')==2:
            for i,k in enumerate((2.5,2.75,3,3.25,3.5,3.75)): put(drum('tom',min(3,i*4//6)),b0+k,.5,-.5+i*.2,0,'drum')
    d=round(.75*Q*SR); e=filt(bus['echo'].sum(0)/2,lo=250,hi=3800); echo=np.zeros((2,N))
    for k in range(1,6): echo[k%2]+=np.roll(e,d*k)*.58**k*1.5
    # Everything but the drums ducks a little on each kick, which keeps a busy mix readable.
    duck=np.ones(N); shape=1-.3*np.exp(-np.arange(int(.18*SR))/SR/.06)
    for bi,bar in enumerate(song['bars']):
        o={**song['base'],**bar}
        if o.get('drums'):
            for k in song['kit'][o['drums']][0]: i=(int((bi*4+k)*Q*SR)+np.arange(len(shape)))%N; duck[i]=np.minimum(duck[i],shape)
    # Levels in dB against the lead, so every song gets a clear melody whatever its instruments are.
    rms=lambda a:20*np.log10(np.sqrt((a**2).mean())+1e-9)
    level={'lead':0,'drum':0,'bass':-3.5,'pad':-8,'arp':-9,**song.get('mix',{})}
    g={k:10**((v-20-rms(bus[k]))/20) for k,v in level.items()}
    x=sum(bus[k]*g[k]*(duck if k in('bass','arp','pad') else 1) for k in('lead','bass','arp','pad','drum'))+echo*g['lead']*song.get('wet',1)
    x=x.T; x/=np.sqrt((x**2).mean())/.165; x=np.tanh(x*1.05)/1.05
    roll=int(.1*SR); out=np.concatenate([x[-roll:],x,x[:roll]]) if loops==1 else np.concatenate([x]*loops)
    print(path,'%.1fs'%(N/SR),'peak %.2f rms %.1f'%(np.abs(out).max(),rms(x)),{k:round(float(rms(bus[k]*v)),1) for k,v in g.items()})
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','libmp3lame','-b:a','160k',path],input=out.astype(np.float32).tobytes(),check=True)
