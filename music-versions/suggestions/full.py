# The two chosen tracks as full songs. Usage: python full.py space|attack
import sys
from engine import render
from songs import space, attack, mel, bars

def again(section, **extra): return [{**bar, **extra} for bar in section]
def with_last(section, **extra): return section[:-1] + [{**section[-1], **extra}]

s = space['bars']
bridge = bars([
 ('Am','A4 1,C5 1,E5 2',dict(drums='',crash=1)),('Em','D5 1.5,E5 .5,B4 2',dict(drums='')),('F','C5 1,F5 1,A5 2',dict(drums='')),('C','G5 2.5,E5 .5,C5 1',dict(drums='',fill=1)),
 ('Dm','F5 1,E5 .5,F5 .5,A5 2',{}),('Em','G5 1,E5 .5,G5 .5,B5 2',{}),('F','C6 1.5,A5 .5,F5 1,A5 1',dict(har=1)),('G','B5 1,D6 1,G5 2',dict(har=1,fill=2))])
theme = again(s[:4], drums='half', har=1, arp=2, fill=0)
space['bars'] = s + bridge + with_last(theme, fill=1) + again(s[4:8], har=1, arp=2) + again(s[8:], arp=2, oct=1)

a = attack['bars']
attack['chords']['G'] = (31, (59, 62, 67))
middle = bars([
 ('Am','A5 .75,C6 .75,E5 .5,A5 1,C6 1',dict(crash=1)),('D','D6 1.5,C6 .5,A5 .5,F#5 .5,D5 1',{}),('G','B5 .75,D6 .75,G5 .5,B5 1,A5 1',{}),('Em','G5 2.5,E5 .5,F#5 .5,G5 .5',dict(fill=1)),
 ('C','E5 .75,G5 .75,C6 .5,B5 .75,G5 .75,E5 .5',dict(har=1)),('D','F#5 .75,A5 .75,D6 .5,C6 1,A5 1',dict(har=1)),('B','B5 1.5,A5 .5,F#5 1,D#5 1',dict(har=1)),('B','F#5 .5,G5 .5,A5 .5,B5 .5,D#6 2',dict(har=1,hits=(2,2.75),fill=2))])
finale = bars([
 ('Am','E6 1.5,C6 .5,A5 1,C6 1',dict(crash=1)),('D','D6 .75,F#6 .75,D6 .5,A5 1,D6 1',{}),('C','G6 1.5,E6 .5,C6 1,G5 1',{}),('B','F#6 2,D#6 .5,B5 .5,A5 .5,F#5 .5',dict(hits=(0,1.5),fill=2))])
attack['bars'] = (a + with_last(again(a[:4], arp=1), fill=2) + again(middle, bl=1, arp=3, pad=.8)
                  + again(a[4:12], har=1, arp=1) + a[12:] + again(finale, bl=1, har=1, arp=2, pad=.9))

if __name__ == '__main__':
    render({'space': space, 'attack': attack}[sys.argv[1]], sys.argv[1] + '.mp3')
