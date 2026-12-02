# Queen City — procedural vehicle generator (run with Blender's bpy module)
# Each car: lofted body -> subdivision -> wheel-arch booleans -> region materials -> wheels -> GLB
import bpy, bmesh, math, sys, os
from mathutils import Vector
OUT = sys.argv[-1] if sys.argv[-1].endswith('/') else os.path.join(os.path.dirname(__file__), '../assets/')

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def M(name, color, metal=0.0, rough=0.5, emit=None, alpha=1.0):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = 3.0
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        m.blend_method = 'BLEND' if hasattr(m,'blend_method') else None
    return m

def interp(pts, u):
    for i in range(len(pts)-1):
        a, b = pts[i], pts[i+1]
        if u <= b[0]:
            t = (u-a[0])/max(1e-6, b[0]-a[0])
            t = t*t*(3-2*t)  # smoothstep for nicer curves
            return a[1]+(b[1]-a[1])*t
    return pts[-1][1]

def body(spec):
    L = spec['L']; belt = spec['belt']; NR = 44; NP = 28
    us = [ (1-math.cos(math.pi*i/(NR-1)))/2 for i in range(NR) ]
    bm = bmesh.new(); rings = []
    for u in us:
        zt = interp(spec['top'], u); zb = interp(spec['bot'], u); w = interp(spec['w'], u)
        zc = (zt+zb)/2; h = (zt-zb)/2
        endk = 1.0
        if u < 0.012 or u > 0.988: endk = 0.92
        ring = []
        for k in range(NP):
            a = 2*math.pi*k/NP
            c, s = math.cos(a), math.sin(a)
            n = spec.get('n', 5.0)
            x = w*endk*math.copysign(abs(c)**(2/n), c)
            z = zc + h*math.copysign(abs(s)**(2/n), s)
            if z > belt:
                f = min(1, (z-belt)/max(0.05, zt-belt))
                x *= 1 - spec.get('taper', 0.22)*f
            ring.append(bm.verts.new((x, L*(0.5-u), z)))
        rings.append(ring)
    for r in range(NR-1):
        for k in range(NP):
            a, b = rings[r][k], rings[r][(k+1) % NP]
            c, d = rings[r+1][(k+1) % NP], rings[r+1][k]
            bm.faces.new((a, b, c, d))
    bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    bm.normal_update()
    me = bpy.data.meshes.new('body'); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('Body', me); bpy.context.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    for f in me.polygons: f.use_smooth = True
    sub = ob.modifiers.new('sub', 'SUBSURF'); sub.levels = 1; sub.render_levels = 1
    bpy.ops.object.modifier_apply(modifier='sub')
    # wheel arches
    for (wy, wr) in spec['wheels']:
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=wr+0.07, depth=3, location=(0, wy, wr+0.02), rotation=(0, math.pi/2, 0))
        cyl = bpy.context.active_object
        bpy.context.view_layer.objects.active = ob
        bo = ob.modifiers.new('arch', 'BOOLEAN'); bo.operation = 'DIFFERENCE'; bo.object = cyl; bo.solver = 'EXACT'
        bpy.ops.object.modifier_apply(modifier='arch')
        bpy.data.objects.remove(cyl, do_unlink=True)
    return ob

def assign(ob, spec):
    me = ob.data
    names = ['Paint', 'Paint2', 'Glass', 'Trim', 'LightF', 'LightR', 'Chrome']
    mats = {
        'Paint': M('Paint', (0.8, 0.1, 0.15), 0.6, 0.28),
        'Paint2': M('Paint2', (0.8, 0.1, 0.15), 0.6, 0.28),
        'Glass': M('Glass', (0.02, 0.03, 0.05), 0.9, 0.06),
        'Trim': M('Trim', (0.03, 0.03, 0.035), 0.2, 0.6),
        'LightF': M('LightF', (1, 0.97, 0.85), 0, 0.2, emit=(1, 0.95, 0.8)),
        'LightR': M('LightR', (0.8, 0.02, 0.03), 0, 0.2, emit=(1, 0.05, 0.05)),
        'Chrome': M('Chrome', (0.9, 0.9, 0.92), 1, 0.12),
    }
    me.materials.clear()
    for n in names: me.materials.append(mats[n])
    L = spec['L']; belt = spec['belt']; c0, c1 = spec['cabin']; d0, d1 = spec.get('doors', (0.3, 0.7))
    for f in me.polygons:
        c = f.center; n = f.normal; u = 0.5 - c.y/L
        idx = 0
        if c.z > belt+0.02 and c0 < u < c1 and n.z < 0.82: idx = 2            # glass
        elif c.z < 0.40 and (abs(n.x) > 0.4 or abs(n.y) > 0.4 or n.z < -0.3): idx = 3  # sills / underbody
        elif spec.get('lightbar') and d0 < u < d1 and 0.45 < c.z < belt and abs(n.x) > 0.6: idx = 1  # police doors
        elif abs(c.z-belt) < 0.03 and abs(n.x) > 0.6 and c0 < u < c1: idx = 3  # window seal
        f.material_index = idx

def box(name, size, loc, mat, bevel=0.02, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2
        bpy.ops.object.modifier_apply(modifier='b')
    o.data.materials.append(mat)
    for p in o.data.polygons: p.use_smooth = False
    if parent: o.parent = parent
    return o

def wheel(name, loc, r, w, caliper=(0.15, 0.15, 0.16)):
    tire = M('Tire', (0.02, 0.02, 0.022), 0, 0.9)
    rim = M('Rim', (0.72, 0.73, 0.77), 1, 0.22)
    dark = M('RimDark', (0.08, 0.08, 0.09), 0.8, 0.35)
    emp = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(emp); emp.location = loc
    side = 1 if loc[0] > 0 else -1
    # tire: torus-like profile via beveled cylinder with inner hole
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r, depth=w, rotation=(0, math.pi/2, 0))
    t = bpy.context.active_object; t.name = name+'_tire'
    b = t.modifiers.new('b', 'BEVEL'); b.width = 0.07; b.segments = 4; b.limit_method = 'ANGLE'; bpy.ops.object.modifier_apply(modifier='b')
    for p in t.data.polygons: p.use_smooth = True
    t.data.materials.append(tire); t.parent = emp
    # dished rim face (outer side), barrel, hub and multi-spoke pattern
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=r*0.7, depth=w*0.12, location=(side*w*0.43, 0, 0), rotation=(0, math.pi/2, 0))
    o = bpy.context.active_object; o.data.materials.append(dark); o.parent = emp
    bpy.ops.mesh.primitive_torus_add(major_radius=r*0.66, minor_radius=0.025, major_segments=32, minor_segments=6, location=(side*w*0.5, 0, 0), rotation=(0, math.pi/2, 0))
    o = bpy.context.active_object; o.data.materials.append(rim); o.parent = emp
    for p in o.data.polygons: p.use_smooth = True
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=r*0.16, depth=w*0.2, location=(side*w*0.5, 0, 0), rotation=(0, math.pi/2, 0))
    o = bpy.context.active_object; o.data.materials.append(rim); o.parent = emp
    n = 7
    for k in range(n):
        a = k*2*math.pi/n
        for da in (-0.09, 0.09):
            bpy.ops.mesh.primitive_cube_add(size=1, location=(side*w*0.5, math.cos(a+da)*r*0.4, math.sin(a+da)*r*0.4), rotation=(a+da, 0, 0))
            s2 = bpy.context.active_object; s2.scale = (0.035, 0.035, r*0.5); s2.data.materials.append(rim); s2.parent = emp
    # brake disc + caliper (visible through spokes)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=r*0.55, depth=0.03, location=(side*w*0.25, 0, 0), rotation=(0, math.pi/2, 0))
    o = bpy.context.active_object; o.data.materials.append(M('Disc', (0.45, 0.45, 0.47), 0.9, 0.4)); o.parent = emp
    bpy.ops.mesh.primitive_cube_add(size=1, location=(side*w*0.3, -r*0.25, r*0.38)); o = bpy.context.active_object; o.scale = (0.06, 0.16, 0.1)
    o.data.materials.append(M('Caliper', caliper, 0.3, 0.4)); o.parent = emp
    return emp

def details(spec, root, W):
    """Separate light units, grille, bumpers, plates, handles: crisp parts instead of painted faces."""
    L = spec['L']; nose = spec['nose']; tail = spec['tail']
    lf = bpy.data.materials.get('LightF') or M('LightF', (1, 0.97, 0.85), 0, 0.2, emit=(1, 0.95, 0.8))
    lr = bpy.data.materials.get('LightR') or M('LightR', (0.8, 0.02, 0.03), 0, 0.2, emit=(1, 0.05, 0.05))
    trim = bpy.data.materials['Trim']; chrome = bpy.data.materials['Chrome']
    plate = M('Plate', (0.92, 0.92, 0.9), 0, 0.5)
    wf = interp(spec['w'], 0.975); wr = interp(spec['w'], 0.03)
    yF = -L/2 + 0.07; yR = L/2 - 0.06
    hz = nose - 0.12
    for sx in (-1, 1):
        box('head', (0.36, 0.16, 0.12), (sx*(wf-0.28), yF, hz), lf, 0.03, root)
        box('headbez', (0.4, 0.13, 0.15), (sx*(wf-0.28), yF+0.035, hz), trim, 0.03, root)
        box('drl', (0.3, 0.03, 0.025), (sx*(wf-0.3), yF-0.01, hz-0.09), lf, 0.008, root)
        box('tail', (0.42, 0.1, 0.13), (sx*(wr-0.26), yR, tail-0.12), lr, 0.025, root)
        box('fog', (0.12, 0.05, 0.06), (sx*(wf-0.3), yF-0.02, 0.42), lf, 0.01, root)
        # door handles
        hy = L*(0.5-(spec['cabin'][0]+spec['cabin'][1])/2)
        box('handle', (0.03, 0.14, 0.03), (sx*(W*0.99), hy, spec['belt']-0.1), chrome, 0.008, root)
    if spec.get('lightbarTail', True):
        box('tailbar', (W*0.7, 0.05, 0.04), (0, yR+0.02, tail-0.07), lr, 0.01, root)
    gz = nose - 0.3
    box('grille', (W*0.62, 0.1, 0.18), (0, yF-0.01, gz), trim, 0.02, root)
    box('grillebar', (W*0.62, 0.11, 0.02), (0, yF-0.015, gz+0.04), chrome, 0.005, root)
    box('bumperF', (W*1.72, 0.14, 0.16), (0, -L/2+0.12, 0.38), trim, 0.04, root)
    box('bumperR', (W*1.72, 0.14, 0.16), (0, L/2-0.12, 0.4), trim, 0.04, root)
    box('plateF', (0.5, 0.02, 0.12), (0, -L/2+0.04, 0.5), plate, 0.005, root)
    box('plateR', (0.5, 0.02, 0.12), (0, L/2-0.02, tail-0.32), plate, 0.005, root)
    for sx in (-1, 1): box('skirt', (0.06, L*0.42, 0.08), (sx*(W*0.98), 0, 0.38), trim, 0.02, root)

def build(kind, spec):
    clear()
    root = bpy.data.objects.new('Car_'+kind, None); bpy.context.collection.objects.link(root)
    b = body(spec); assign(b, spec); b.parent = root
    W = interp(spec['w'], 0.5)
    trim = bpy.data.materials['Trim']; chrome = bpy.data.materials['Chrome']
    for (wy, wr) in spec['wheels']:
        for sx in (-1, 1):
            nm = ('wheel_f' if wy < 0 else 'wheel_r') + ('l' if sx < 0 else 'r')
            wheel(nm, (sx*(W-0.15), wy, wr), wr, 0.27, (0.75, 0.08, 0.06) if kind == 'coupe' else (0.15, 0.15, 0.16)).parent = root
    details(spec, root, W)
    for sx in (-1, 1):  # mirrors
        y = spec['L']*(0.5-spec['cabin'][1])+0.25
        box('mirror', (0.18, 0.1, 0.1), (sx*(W*0.86+0.06), y, spec['belt']+0.1), bpy.data.materials['Paint'], 0.02, root)
    # exhaust
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.05, depth=0.2, location=(0.45, spec['L']/2-0.05, 0.33), rotation=(math.pi/2, 0, 0))
    e = bpy.context.active_object; e.data.materials.append(chrome); e.parent = root
    if spec.get('spoiler'):
        y = spec['L']/2-0.18
        box('wing', (W*1.6, 0.28, 0.04), (0, y, spec['tail']+0.24), trim, 0.01, root)
        for sx in (-0.6, 0.6): box('strut', (0.05, 0.08, 0.22), (sx, y, spec['tail']+0.12), trim, 0, root)
    if spec.get('bed'):
        u0, u1 = spec['bed']; y0 = spec['L']*(0.5-u0); y1 = spec['L']*(0.5-u1)
        box('bedfloor', (W*1.62, abs(y0-y1)-0.1, 0.06), (0, (y0+y1)/2, spec['bedz']), trim, 0, root)
    if spec.get('lightbar'):
        y = spec['L']*(0.5-(spec['cabin'][0]+spec['cabin'][1])/2)
        top = interp(spec['top'], (spec['cabin'][0]+spec['cabin'][1])/2)
        box('lb_base', (1.1, 0.26, 0.06), (0, y, top+0.02), trim, 0.01, root)
        r = box('lb_red', (0.5, 0.22, 0.12), (-0.28, y, top+0.1), M('SirenR', (1, 0, 0), 0, 0.2, emit=(1, 0, 0)), 0.02, root)
        bl = box('lb_blue', (0.5, 0.22, 0.12), (0.28, y, top+0.1), M('SirenB', (0, 0.1, 1), 0, 0.2, emit=(0, 0.2, 1)), 0.02, root)
        box('pushbar', (1.2, 0.08, 0.35), (0, -spec['L']/2-0.06, 0.5), trim, 0.02, root)
    if spec.get('roofrack'):
        y = spec['L']*(0.5-(spec['cabin'][0]+spec['cabin'][1])/2); top = interp(spec['top'], 0.5)
        for sx in (-0.6, 0.6): box('rail', (0.05, spec['L']*0.35, 0.05), (sx, y, top+0.03), trim, 0, root)
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'car_{kind}.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_yup=True, export_materials='EXPORT')
    tris = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH')
    print(kind, 'faces', tris)

SPECS = {
 'sedan': dict(L=4.7, belt=1.0, nose=0.88, tail=1.0, n=5,
    top=[(0,0.62),(0.04,0.98),(0.2,1.03),(0.33,1.43),(0.42,1.47),(0.58,1.46),(0.72,1.02),(0.95,0.86),(1,0.62)],
    bot=[(0,0.42),(0.06,0.3),(0.94,0.3),(1,0.42)], w=[(0,0.8),(0.07,0.92),(0.5,0.95),(0.93,0.91),(1,0.8)],
    cabin=(0.24,0.74), doors=(0.32,0.68), wheels=[(-1.45,0.36),(1.42,0.36)]),
 'coupe': dict(L=4.5, belt=0.86, nose=0.7, tail=0.92, n=6, taper=0.28, spoiler=True,
    top=[(0,0.62),(0.05,0.92),(0.15,0.95),(0.3,1.2),(0.5,1.24),(0.68,0.88),(0.95,0.68),(1,0.5)],
    bot=[(0,0.36),(0.06,0.24),(0.94,0.24),(1,0.32)], w=[(0,0.86),(0.12,0.99),(0.5,0.93),(0.85,0.97),(1,0.82)],
    cabin=(0.24,0.7), doors=(0.34,0.66), wheels=[(-1.42,0.35),(1.38,0.36)]),
 'suv': dict(L=4.9, belt=1.18, nose=1.08, tail=1.3, n=7, taper=0.14, roofrack=True,
    top=[(0,0.95),(0.03,1.62),(0.08,1.8),(0.6,1.82),(0.76,1.24),(0.96,1.1),(1,0.85)],
    bot=[(0,0.55),(0.06,0.42),(0.94,0.42),(1,0.55)], w=[(0,0.9),(0.06,0.98),(0.5,1.0),(0.94,0.98),(1,0.9)],
    cabin=(0.05,0.77), doors=(0.25,0.7), wheels=[(-1.55,0.42),(1.5,0.42)]),
 'pickup': dict(L=5.4, belt=1.12, nose=1.08, tail=1.08, n=7, taper=0.12, bed=(0.02,0.38), bedz=0.82,
    top=[(0,1.08),(0.37,1.1),(0.4,1.78),(0.62,1.8),(0.74,1.22),(0.96,1.12),(1,0.85)],
    bot=[(0,0.55),(0.05,0.45),(0.95,0.45),(1,0.55)], w=[(0,0.95),(0.04,1.0),(0.5,1.0),(0.95,0.98),(1,0.9)],
    cabin=(0.39,0.75), doors=(0.4,0.7), wheels=[(-1.8,0.44),(1.6,0.44)]),
 'police': dict(L=4.9, belt=1.0, nose=0.88, tail=1.0, n=5, lightbar=True,
    top=[(0,0.62),(0.04,0.98),(0.2,1.03),(0.33,1.44),(0.42,1.48),(0.58,1.47),(0.72,1.02),(0.95,0.86),(1,0.62)],
    bot=[(0,0.42),(0.06,0.3),(0.94,0.3),(1,0.42)], w=[(0,0.8),(0.07,0.93),(0.5,0.96),(0.93,0.92),(1,0.8)],
    cabin=(0.24,0.74), doors=(0.26,0.74), wheels=[(-1.5,0.37),(1.47,0.37)]),
 'van': dict(L=5.3, belt=1.25, nose=1.05, tail=1.4, n=8, taper=0.06,
    top=[(0,1.0),(0.02,2.1),(0.78,2.15),(0.86,1.4),(0.97,1.15),(1,0.85)],
    bot=[(0,0.5),(0.04,0.42),(0.96,0.42),(1,0.5)], w=[(0,0.95),(0.04,1.0),(0.96,1.0),(1,0.9)],
    cabin=(0.79,0.88), doors=(0.05,0.75), wheels=[(-1.65,0.4),(1.7,0.4)]),
}
for k, s in SPECS.items(): build(k, s)
