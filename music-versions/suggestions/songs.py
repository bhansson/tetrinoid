# Four original sketches for the game music. Usage: python songs.py 1|2|3|4
import sys
from engine import render
def mel(s): # "D5 1.5, - .5" : note and beats, - is a rest
    return [(None if n=='-' else n,float(b)) for n,b in (p.split() for p in s.split(','))]
def bars(rows,extra={}): return [{'c':c,**({'mel':mel(m)} if m else {}),**o} for c,m,o in rows]
_=None
KIT={'rock':((0,1.5,2,2.75),(1,3),'x.x.x.o.'),'drive':((0,1,2,3),(1,3),'xxoxxxox'),'half':((0,1.75,2.5),(2,),'x.xx'),'funk':((0,.75,2.25,2.5),(1,3),'xxxxxoxx'),'soft':((0,2),(),'..x.')}

hero=dict(bpm=125,lead='brass',bass='drive',kit=KIT,base=dict(pad=.9,arp=1,drums='rock'),
 bassline=[[0,_,0,0,12,_,0,0,0,_,0,0,12,_,7,12]],
 chords={'Dm':(38,(62,65,69)),'Bb':(34,(58,62,65)),'C':(36,(60,64,67)),'F':(41,(60,65,69)),'A':(33,(57,61,64)),'Gm':(31,(58,62,67))},
 bars=bars([
 ('Dm','D5 1.5,A4 .5,D5 .5,E5 .5,F5 1',dict(crash=1)),('Bb','F5 1.5,E5 .5,D5 1,Bb4 1',{}),('C','E5 1.5,C5 .5,E5 .5,F5 .5,G5 1',{}),('Dm','A5 3,G5 .5,F5 .5',{}),
 ('Bb','Bb5 1.5,A5 .5,G5 .5,F5 .5,D5 1',{}),('C','G5 1.5,F5 .5,E5 .5,C5 .5,E5 1',{}),('F','F5 1,C5 .5,F5 .5,A5 1.5,G5 .5',{}),('A','A5 2,C#5 .5,E5 .5,A5 .5,C#6 .5',dict(fill=2)),
 ('Dm','D6 2.5,C6 .5,A5 .5,C6 .5',dict(crash=1,har=1,arp=2)),('Bb','Bb5 1.5,A5 .5,F5 1,D5 1',dict(har=1,arp=2)),('F','A5 1.5,G5 .5,F5 .5,G5 .5,A5 1',dict(har=1,arp=2)),('C','G5 3,E5 .5,G5 .5',dict(har=1,arp=2,fill=1)),
 ('Gm','Bb5 1.5,A5 .5,G5 1,D5 1',dict(har=1,arp=2)),('Bb','F5 1,G5 .5,A5 .5,Bb5 1,D6 1',dict(har=1,arp=2)),('C','C6 1.5,Bb5 .5,A5 .5,G5 .5,E5 1',dict(har=1,arp=2)),('A','A5 1,C#6 1,E6 1.5,C#6 .5',dict(har=1,arp=2,fill=2))]))

attack=dict(bpm=140,lead='sync',bass='drive',kit=KIT,base=dict(pad=.55,drums='drive',chip=(0,.75,1.5,2.5,3.25)),
 bassline=[[0,0,12,0,0,10,0,12,0,0,12,0,3,3,5,7],[0,0,12,0,0,12,0,0,0,0,12,0,0,12,7,12]],
 chords={'Em':(28+12,(59,64,67)),'C':(36,(60,64,67)),'D':(38,(57,62,66)),'B':(35,(59,63,66)),'Am':(33,(57,60,64))},
 bars=bars([
 ('Em','',dict(crash=1,hits=(0,.75,1.5))),('Em','',dict(hits=(2.5,3.25))),('Em','',dict(hits=(0,.75,1.5))),('B','',dict(bl=1,hits=(0,1.5,2.5),fill=1)),
 ('Em','B4 .75,E5 .75,G5 .5,F#5 .75,E5 .75,D5 .5',dict(crash=1)),('Em','E5 2.5,B4 .5,D5 .5,E5 .5',{}),('C','G5 .75,E5 .75,C5 .5,E5 .75,G5 .75,A5 .5',dict(bl=1)),('D','A5 1.5,G5 .5,F#5 1,D5 1',dict(bl=1,fill=1)),
 ('Em','B5 .75,G5 .75,E5 .5,G5 .75,A5 .75,B5 .5',dict(har=1)),('Em','B5 1.5,A5 .25,G5 .25,F#5 1,G5 1',dict(har=1)),('C','E5 .75,G5 .75,C6 .5,B5 1,G5 1',dict(bl=1,har=1)),('B','F#5 1.5,D#5 .5,B4 .5,D#5 .5,F#5 .5,B5 .5',dict(bl=1,fill=2)),
 ('Am','C6 1.5,B5 .5,A5 1,E5 1',dict(bl=1,crash=1,har=1,arp=1,pad=.8)),('D','D6 1.5,C6 .5,A5 1,F#5 1',dict(bl=1,har=1,arp=1,pad=.8)),('C','E6 1.5,D6 .5,C6 .5,B5 .5,G5 1',dict(bl=1,har=1,arp=1,pad=.8)),('B','D#6 1.5,B5 .5,B5 .5,A5 .5,G5 .5,F#5 .5',dict(bl=1,har=1,arp=1,hits=(0,1.5),fill=2))]))

space=dict(bpm=112,lead='glass',bass='drive',kit=KIT,wet=1.35,mix=dict(drum=-3,arp=-7,pad=-6),base=dict(pad=1.25,arp=3,drums='half',blen=1.6),
 bassline=[[0,_,_,0,_,_,12,_,0,_,_,7,_,_,12,_]],
 chords={'Am':(33,(60,64,71)),'F':(41-12,(57,60,64)),'C':(36,(60,64,67)),'G':(31,(59,62,67)),'Em':(40-12+12,(59,62,67)),'Dm':(38,(57,60,65)),'E':(40,(59,64,68))},
 bars=bars([
 ('Am','E5 3,D5 .5,C5 .5',dict(drums='soft',crash=1)),('F','A4 2,C5 1,E5 1',dict(drums='soft')),('C','G5 3,E5 .5,D5 .5',dict(drums='soft')),('G','B4 2,D5 1,G5 1',dict(drums='soft',fill=1)),
 ('F','A5 2,G5 1,F5 1',dict(crash=1)),('G','G5 1.5,D5 .5,B4 1,D5 1',{}),('Em','G5 2,B4 1,E5 1',{}),('Am','E5 3,- 1',dict(fill=2)),
 ('F','A5 1.5,C6 .5,A5 1,F5 1',dict(crash=1,har=1)),('G','B5 1.5,A5 .5,G5 1,D5 1',dict(har=1)),('C','E6 2,D6 .5,C6 .5,G5 1',dict(har=1)),('Am','A5 3,B5 .5,C6 .5',dict(har=1,fill=1)),
 ('Dm','D6 1.5,C6 .5,A5 1,F5 1',dict(har=1)),('F','A5 1,G5 1,F5 1,C5 1',dict(har=1)),('E','E5 1,G#5 1,B5 1.5,A5 .5',dict(har=1)),('E','G#5 3,B5 1',dict(har=1,fill=2))]))

funk=dict(bpm=120,lead='reed',bass='slap',kit=KIT,base=dict(pad=.5,drums='funk',chip=(.75,1.75,2.5),blen=1.2),
 bassline=[[0,_,_,12,_,0,_,10,_,12,_,0,3,_,5,7],[0,_,12,_,_,0,12,_,0,_,_,12,_,7,7,12]],
 chords={'Cm':(36,(58,60,63)),'F':(29,(57,60,63)),'Ab':(32,(56,60,63)),'Bb':(34,(58,62,65)),'G':(31,(59,62,65))},
 bars=bars([
 ('Cm','- .5,G4 .25,Bb4 .25,C5 .75,Eb5 .75,C5 .5,Bb4 .5,G4 .5',dict(crash=1)),('F','A4 .75,C5 .75,Eb5 .5,D5 .75,C5 .25,A4 1',dict(bl=1)),('Cm','- .5,G5 .25,F5 .25,Eb5 .75,F5 .75,G5 .5,Bb5 1',{}),('F','A5 .75,G5 .25,F5 .5,Eb5 .5,C5 .5,D5 .5,Eb5 .5,C5 .5',dict(bl=1,fill=1)),
 ('Ab','C5 .75,Eb5 .75,Ab5 .5,G5 1,Eb5 1',dict(bl=1,pad=.9)),('Bb','D5 .75,F5 .75,Bb5 .5,A5 .5,F5 .5,D5 1',dict(bl=1,pad=.9)),('Cm','Eb5 .5,D5 .25,C5 .25,G5 2,F5 .5,Eb5 .5',dict(pad=.9)),('Cm','C5 2,- 1,Bb4 .25,C5 .25,Eb5 .25,F5 .25',dict(hits=(2,2.75),fill=1)),
 ('Cm','G5 1.5,Bb5 .5,C6 .75,Bb5 .75,G5 .5',dict(crash=1,har=1,arp=1)),('F','A5 1.5,F5 .5,Eb5 .75,C5 .75,F5 .5',dict(bl=1,har=1,arp=1)),('Cm','G5 .25,F5 .25,Eb5 .25,C5 .25,Eb5 .5,F5 .5,G5 1,C6 1',dict(har=1,arp=1)),('F','D6 .75,C6 .75,A5 .5,F5 1,A5 1',dict(bl=1,har=1,arp=1,fill=1)),
 ('Ab','C6 1.5,Bb5 .5,Ab5 1,Eb5 1',dict(bl=1,har=1,arp=2,pad=.9)),('Bb','D6 1.5,C6 .5,Bb5 1,F5 1',dict(bl=1,har=1,arp=2,pad=.9)),('G','B5 .75,G5 .75,D5 .5,F5 .75,Ab5 .75,B5 .5',dict(bl=1,har=1,hits=(0,.75,1.5))),('G','D6 2,B5 .5,G5 .5,F5 .5,D5 .5',dict(bl=1,har=1,fill=2))]))

SONGS={'1':(hero,'1-hjalten'),'2':(attack,'2-anfallet'),'3':(space,'3-rymden'),'4':(funk,'4-funken')}
if __name__=='__main__':
    song,name=SONGS[sys.argv[1]]; render(song,name+'.mp3')
