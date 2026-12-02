# Queen City

An original open-world crime game set in **Uptown Charlotte, North Carolina**. It runs in the browser on desktop and **iPad** (touch controls).

**Play:** https://zz-games.github.io/GTA-Queen-City/ (or open `index.html`; it's one self-contained file)

## What's in it
- **Charlotte from real data.** The Uptown street grid uses its real rotation and real street names (Tryon, Trade, College, Church, 1st through 11th, MLK Blvd, Stonewall), plus the I-277 loop, I-77 and South End. Landmark sites come from real coordinates: the skyline towers, the stadium, the arena, the ballpark and Romare Bearden Park. Freight rail, the light-rail corridor, parks and police stations come from **Mecklenburg County GIS open data** (MIT, see `tools/MECKLENBURG_DATA_LICENSE.txt`). Building names are fictional stand-ins.
- **Cars and weapons modeled in Blender** (`tools/cars.py`, `tools/weapons.py`, run headless with the `bpy` module). Six vehicles: sedan, sports coupe, SUV, pickup, van and police interceptor. Seven weapons: pistol, SMG, shotgun, carbine, sniper, RPG and grenades.
- **Sandbox (no story):** you spawn outside Bank of America Stadium. Open the **☰ Sandbox** menu (T on a keyboard) for God Mode, Infinite Ammo, Never Wanted, Explosive Bullets, Super Jump, Fast Run, Slow Motion and Freeze Time. It also spawns any vehicle including a **battle tank**, unlocks every weapon, sets the wanted level or time of day, and teleports you to Charlotte landmarks.
- **17 weapons on a touch weapon wheel** (GUNS button, or Tab): fists, bat, pistol, heavy revolver, SMG, pump shotgun, carbine, assault rifle, combat MG, minigun, marksman and heavy snipers, grenade launcher, rocket launcher, homing launcher, grenades and Molotovs.
- **Money:** green $ blips are street jobs (package runs, rush deliveries, ride shares). Sell clean cars at Tasha's Body Shop.
- **Systems:** a heat-based 1–5 star wanted level with police cars, officers on foot and a helicopter. AI traffic follows the street network and stops at traffic signals. Pedestrians panic, the light-rail train runs on the real track, and the day/night cycle includes golden hour. Also: Lock & Load gun shop, body-shop respray, safehouse saves, and a GPS route on the minimap.
- **Minimal HUD.** Prompts and touch buttons only appear when you can use them.
- **iPad:** floating joystick, swipe to look, contextual buttons and aim assist, with Low/Medium/High graphics settings. Tip: use Share → Add to Home Screen to play full-screen.

## Controls (desktop)
WASD move/drive · Mouse look · LMB shoot (tank: fire shell) · RMB aim · F enter/exit/interact · Space jump/drift · Shift sprint · Tab weapon wheel · T sandbox · Q/E switch weapon · R reload · G grenade · B radio · H horn/body shop · M map · Esc pause

## Build
```
npm install
python3 tools/mapdata.py      # needs a checkout of mecklenburg-gis/mecklenburg-gis-opendata
python3 tools/cars.py assets/ && python3 tools/weapons.py assets/ && python3 tools/tank.py assets/   # pip install bpy
npm run build                 # -> index.html
```
All characters, companies and events are fictional. This is an original game and isn't affiliated with any game publisher.
