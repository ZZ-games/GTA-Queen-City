# Queen City — weapon models (Blender bpy). Forward = -Y in Blender (=> +Z in glTF), grip origin at 0.
import bpy, math, os, sys
OUT = sys.argv[-1]
def mat(n, c, m=0.6, r=0.4, e=None):
    x = bpy.data.materials.get(n)
    if x: return x
    x = bpy.data.materials.new(n); x.use_nodes = True; b = x.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = m; b.inputs['Roughness'].default_value = r
    if e: b.inputs['Emission Color'].default_value = (*e, 1); b.inputs['Emission Strength'].default_value = 2
    return x
def box(s, l, m, rot=(0,0,0), bev=0.004):
    bpy.ops.mesh.primitive_cube_add(size=1, location=l, rotation=rot); o = bpy.context.active_object; o.scale = s
    bpy.ops.object.transform_apply(scale=True)
    if bev:
        b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 2; bpy.ops.object.modifier_apply(modifier='b')
    o.data.materials.append(m); return o
def cyl(r, d, l, m, axis='y', v=16):
    rot = {'y': (math.pi/2, 0, 0), 'x': (0, math.pi/2, 0), 'z': (0, 0, 0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=d, location=l, rotation=rot); o = bpy.context.active_object
    o.data.materials.append(m)
    for p in o.data.polygons: p.use_smooth = True
    return o
def export(name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.join()
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, f'wpn_{name}.glb'), export_format='GLB', use_selection=True, export_apply=True)
    print(name, len(bpy.context.active_object.data.polygons))
def new():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return mat('Steel', (0.08, 0.085, 0.09), 0.85, 0.35), mat('Poly', (0.03, 0.03, 0.03), 0.1, 0.7), mat('Wood', (0.35, 0.18, 0.08), 0, 0.6), mat('Tan', (0.55, 0.45, 0.3), 0.1, 0.7)
# pistol
S, P, W, T = new()
box((0.03, 0.2, 0.035), (0, -0.07, 0.08), S); box((0.028, 0.17, 0.03), (0, -0.05, 0.05), P)
box((0.028, 0.06, 0.12), (0, 0.02, -0.0), P, rot=(0.25, 0, 0)); box((0.006, 0.035, 0.03), (0, -0.0, 0.03), S)
cyl(0.007, 0.02, (0, -0.175, 0.085), S); export('pistol')
# smg
S, P, W, T = new()
box((0.045, 0.32, 0.07), (0, -0.1, 0.07), S); box((0.03, 0.05, 0.13), (0, 0.0, -0.01), P, rot=(0.2, 0, 0))
box((0.028, 0.045, 0.18), (0, -0.12, -0.04), S, rot=(-0.1, 0, 0)); cyl(0.012, 0.12, (0, -0.31, 0.08), S)
box((0.02, 0.2, 0.02), (0, 0.17, 0.06), S); box((0.03, 0.03, 0.07), (0, 0.27, 0.04), P); export('smg')
# shotgun
S, P, W, T = new()
cyl(0.016, 0.62, (0, -0.33, 0.09), S); cyl(0.013, 0.5, (0, -0.28, 0.06), S)
box((0.045, 0.2, 0.07), (0, 0.0, 0.07), S); box((0.042, 0.16, 0.05), (0, -0.33, 0.055), W)
box((0.035, 0.05, 0.12), (0, 0.08, 0.0), W, rot=(0.35, 0, 0)); box((0.045, 0.3, 0.09), (0, 0.25, 0.03), W, rot=(-0.12, 0, 0)); export('shotgun')
# assault rifle
S, P, W, T = new()
box((0.05, 0.3, 0.08), (0, -0.05, 0.07), P); box((0.055, 0.28, 0.07), (0, -0.33, 0.075), T)
cyl(0.011, 0.25, (0, -0.58, 0.08), S); box((0.03, 0.06, 0.16), (0, -0.12, -0.03), P, rot=(-0.25, 0, 0))
box((0.032, 0.05, 0.12), (0, 0.05, -0.02), P, rot=(0.3, 0, 0)); box((0.04, 0.26, 0.08), (0, 0.25, 0.05), T, rot=(-0.05, 0, 0))
box((0.022, 0.06, 0.04), (0, -0.05, 0.13), S); box((0.012, 0.012, 0.05), (0, -0.44, 0.13), S); export('rifle')
# sniper
S, P, W, T = new()
cyl(0.012, 0.75, (0, -0.48, 0.085), S); box((0.05, 0.42, 0.07), (0, -0.05, 0.07), mat('Olive', (0.18, 0.2, 0.12), 0.1, 0.6))
cyl(0.022, 0.3, (0, -0.07, 0.15), S); cyl(0.028, 0.04, (0, -0.22, 0.15), S); cyl(0.028, 0.04, (0, 0.08, 0.15), S)
box((0.035, 0.05, 0.12), (0, 0.06, -0.01), P, rot=(0.3, 0, 0)); box((0.045, 0.3, 0.1), (0, 0.3, 0.04), bpy.data.materials['Olive'], rot=(-0.06, 0, 0))
box((0.006, 0.006, 0.12), (0.03, -0.62, 0.03), S, rot=(0.3, 0, 0.3)); box((0.006, 0.006, 0.12), (-0.03, -0.62, 0.03), S, rot=(0.3, 0, -0.3)); export('sniper')
# rpg
S, P, W, T = new()
G = mat('Green', (0.15, 0.2, 0.1), 0.2, 0.6)
cyl(0.045, 1.0, (0, -0.2, 0.12), G); cyl(0.055, 0.12, (0, 0.28, 0.12), S); cyl(0.05, 0.08, (0, -0.68, 0.12), S)
bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.07, radius2=0.01, depth=0.22, location=(0, -0.86, 0.12), rotation=(math.pi/2, 0, 0))
bpy.context.active_object.data.materials.append(mat('Warhead', (0.3, 0.3, 0.25), 0.4, 0.5))
box((0.03, 0.05, 0.12), (0, -0.05, 0.03), P, rot=(0.25, 0, 0)); box((0.03, 0.05, 0.1), (0, -0.35, 0.05), P)
box((0.02, 0.05, 0.06), (0.05, -0.2, 0.19), S); export('rpg')
# grenade
S, P, W, T = new()
bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.045); o = bpy.context.active_object; o.scale = (1, 1, 1.25)
o.data.materials.append(mat('Olive', (0.18, 0.2, 0.12), 0.1, 0.6))
for p in o.data.polygons: p.use_smooth = True
cyl(0.018, 0.03, (0, 0, 0.062), S, axis='z'); box((0.008, 0.012, 0.07), (0.022, 0, 0.03), S); export('grenade')
