"""Build src/data/map.json for Queen City from real Charlotte coordinates.
Real data: Mecklenburg County GIS open data (MIT) - parks, railroads, creeks, greenways,
police/fire stations, libraries, colleges.  Street grid: Uptown's real grid (rotated ~44 deg,
Tryon St / Trade St axes) with real street names; landmark sites from real lat/lon.
Game frame: x = across (toward SE), z = -along Tryon (NE is -z). 1 unit = 1 metre."""
import json, math, os
D = '/home/claude/mecklenburg-gis/mecklenburg-gis-opendata/data/'
LAT0, LON0, TH = 35.22711, -80.84313, math.radians(44)   # Trade & Tryon (Independence Square)
def T(lat, lon):
    de = (lon-LON0)*math.cos(math.radians(LAT0))*111320; dn = (lat-LAT0)*110574
    along = de*math.sin(TH)+dn*math.cos(TH); across = de*math.cos(TH)-dn*math.sin(TH)
    return [round(across, 1), round(-along, 1)]
B = dict(x0=-760, x1=760, z0=-1040, z1=1180)
V = [('Graham St',-480),('Mint St',-360),('Poplar St',-240),('Church St',-120),('Tryon St',0),('College St',120),('Brevard St',240),('Caldwell St',360),('Davidson St',480),('McDowell St',600)]
H = [('11th St',-900),('10th St',-780),('9th St',-650),('8th St',-520),('7th St',-390),('6th St',-260),('5th St',-130),('Trade St',0),('4th St',130),('3rd St',260),('MLK Jr Blvd',390),('1st St',500),('Stonewall St',610)]
WIDE = {'Tryon St':22,'Trade St':22,'MLK Jr Blvd':18,'Stonewall St':18,'South Blvd':20,'Morehead St':18}
vstreets = [dict(name=n, x=x, z0=-1000, z1=720, w=WIDE.get(n,16)) for n,x in V]
hstreets = [dict(name=n, z=z, x0=-720, x1=720, w=WIDE.get(n,16)) for n,z in H]
# South End (beyond the Belk Freeway)
for n,x in [('Camden Rd',-240),('S Tryon St',0),('South Blvd',180),('S Caldwell St',360)]:
    vstreets.append(dict(name=n, x=x, z0=720, z1=1150, w=WIDE.get(n,16)))
for n,z in [('Morehead St',790),('Carson Blvd',900),('Bland St',1010),('Tremont Ave',1120)]:
    hstreets.append(dict(name=n, z=z, x0=-360 if n!='Morehead St' else -720, x1=480 if n!='Morehead St' else 720, w=WIDE.get(n,16)))
freeways = [dict(name='I-277 Brookshire Fwy', kind='h', pos=-1000, a=-720, b=720, w=28),
            dict(name='I-277 Belk Fwy', kind='h', pos=720, a=-720, b=720, w=28),
            dict(name='I-77', kind='v', pos=-720, a=-1000, b=1150, w=28),
            dict(name='I-277 / Independence', kind='v', pos=720, a=-1000, b=720, w=28)]
def pt(lat, lon): return T(lat, lon)
landmarks = [
 dict(id='crown', name='Bank of America Corporate Center', kind='crown', h=265, at=pt(35.22750,-80.84255)),
 dict(id='hale', name='Truist Center', kind='hale', h=201, at=pt(35.22912,-80.84461)),
 dict(id='piedmont', name='Duke Energy Center', kind='piedmont', h=240, at=pt(35.22356,-80.84693)),
 dict(id='jukebox', name='One Wells Fargo Center', kind='jukebox', h=179, at=pt(35.22556,-80.84347)),
 dict(id='plaza', name='Bank of America Plaza', kind='tower', h=153, at=pt(35.22640,-80.84460)),
 dict(id='arena', name='Spectrum Center', kind='arena', h=30, at=pt(35.22513,-80.83921)),
 dict(id='stadium', name='Bank of America Stadium', kind='stadium', h=40, at=pt(35.22583,-80.85283)),
 dict(id='ballpark', name='Truist Field', kind='ballpark', h=18, at=pt(35.22843,-80.84878)),
 dict(id='bearden', name='Romare Bearden Park', kind='park', at=pt(35.22680,-80.84720)),
 dict(id='transit', name='Charlotte Transportation Center', kind='transit', at=pt(35.22594,-80.84000)),
 dict(id='library', name='Main Library', kind='civic', h=22, at=pt(35.22886,-80.84073)),
]
def load(f): return json.load(open(D+f+'.geojson'))['features']
inb = lambda p, m=0: B['x0']-m <= p[0] <= B['x1']+m and B['z0']-m <= p[1] <= B['z1']+m
parks = []
for f in load('parks'):
    p = T(f['geometry']['coordinates'][1], f['geometry']['coordinates'][0])
    if inb(p, -40) and 'PARK' in f['properties']['type']: parks.append(dict(name=f['properties']['name'].title(), at=p))
pois = []
for layer, typ in [('police_stations','police'),('fire_stations','fire'),('libraries','library'),('colleges','college')]:
    for f in load(layer):
        p = T(f['geometry']['coordinates'][1], f['geometry']['coordinates'][0])
        if inb(p, -30): pois.append(dict(type=typ, name=f['properties']['name'].title(), at=p))
def lines(layer, key='name'):
    out = []
    for f in load(layer):
        g = f['geometry']; parts = [g['coordinates']] if g['type']=='LineString' else g['coordinates']
        for c in parts:
            seg = []
            for lon, lat in c:
                p = T(lat, lon)
                if inb(p, 60): seg.append(p)
                elif seg:
                    if len(seg) > 1: out.append(dict(name=f['properties'].get(key,''), pts=seg))
                    seg = []
            if len(seg) > 1: out.append(dict(name=f['properties'].get(key,''), pts=seg))
    return out
def simplify(pl, tol=4):
    # Douglas-Peucker
    if len(pl) < 3: return pl
    a, b = pl[0], pl[-1]; dx, dz = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dz) or 1
    i, dm = 0, 0
    for k in range(1, len(pl)-1):
        d = abs((pl[k][0]-a[0])*dz-(pl[k][1]-a[1])*dx)/L
        if d > dm: i, dm = k, d
    if dm > tol: return simplify(pl[:i+1], tol)[:-1]+simplify(pl[i:], tol)
    return [a, b]
rails = [dict(name=l['name'], pts=simplify(l['pts'])) for l in lines('railroads')]
creeks = [dict(name=l['name'], pts=simplify(l['pts'], 3)) for l in lines('creaks_and_streams') if l['name']]
greenways = [dict(name=l['name'], pts=simplify(l['pts'], 3)) for l in lines('greenways')]
# LYNX-style light rail corridor (Blue Line): 9th St -> South End, between College & Brevard
lightrail = [[180,-650],[180,720],[215,800],[215,1180]]
zones = [dict(name='First Ward', x0=0, x1=720, z0=-1000, z1=0), dict(name='Fourth Ward', x0=-720, x1=0, z0=-1000, z1=0),
         dict(name='Second Ward', x0=0, x1=720, z0=0, z1=720), dict(name='Third Ward', x0=-720, x1=0, z0=0, z1=720),
         dict(name='South End', x0=-760, x1=760, z0=720, z1=1180)]
out = dict(source='Mecklenburg County GIS open data (MIT) + real Uptown Charlotte street grid & landmark coordinates',
           origin=[LAT0, LON0], theta_deg=44, bounds=B, vstreets=vstreets, hstreets=hstreets, freeways=freeways,
           landmarks=landmarks, parks=parks, pois=pois, rails=rails, creeks=creeks, greenways=greenways, lightrail=lightrail, zones=zones)
os.makedirs('src/data', exist_ok=True)
json.dump(out, open('src/data/map.json', 'w'), separators=(',', ':'))
for l in landmarks: print(l['id'], l['at'])
print('parks', [(p['name'], p['at']) for p in parks])
print('pois', [(p['type'], p['name'], p['at']) for p in pois])
print('rails', len(rails), sum(len(r['pts']) for r in rails), 'creeks', len(creeks), 'greenways', len(greenways))
print(os.path.getsize('src/data/map.json'))
