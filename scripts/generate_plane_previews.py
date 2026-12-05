#!/usr/bin/env python3
"""Render lightweight SVG previews from the airplane GLB meshes."""

import json
import math
import struct
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'public' / 'assets'
MODELS = (
    'claude_plane.glb',
    'chatgpt_spitfire_plane.glb',
    'github_copilot_concord.glb',
    'gemini_plane_boing.glb',
    'junie_ufo.glb',
)
WIDTH = 320
HEIGHT = 150
MARGIN = 14
MAX_TRIANGLES = 2200


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def normalize(vector):
    length = math.sqrt(dot(vector, vector))
    return tuple(value / length for value in vector) if length else (0.0, 0.0, 0.0)


def multiply_matrix(a, b):
    return [[sum(a[row][k] * b[k][column] for k in range(4)) for column in range(4)] for row in range(4)]


def node_matrix(node):
    if 'matrix' in node:
        values = node['matrix']
        return [[values[column * 4 + row] for column in range(4)] for row in range(4)]

    x, y, z, w = node.get('rotation', (0, 0, 0, 1))
    sx, sy, sz = node.get('scale', (1, 1, 1))
    tx, ty, tz = node.get('translation', (0, 0, 0))
    rotation = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), tx],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), ty],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), tz],
        [0, 0, 0, 1],
    ]
    for row in range(3):
        rotation[row][0] *= sx
        rotation[row][1] *= sy
        rotation[row][2] *= sz
    return rotation


def transform_point(matrix, point):
    x, y, z = point
    result = [
        matrix[row][0] * x + matrix[row][1] * y + matrix[row][2] * z + matrix[row][3]
        for row in range(4)
    ]
    return tuple(result[index] / result[3] for index in range(3))


def read_glb(path):
    data = path.read_bytes()
    magic, version, declared_length = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF' or version != 2 or declared_length != len(data):
        raise ValueError(f'{path.name} has an invalid GLB header')

    offset = 12
    document = None
    binary = b''
    while offset < len(data):
        chunk_length, chunk_type = struct.unpack_from('<II', data, offset)
        offset += 8
        chunk = data[offset:offset + chunk_length]
        offset += chunk_length
        if chunk_type == 0x4E4F534A:
            document = json.loads(chunk.decode('utf-8'))
        elif chunk_type == 0x004E4942:
            binary = chunk
    if document is None:
        raise ValueError(f'{path.name} has no JSON chunk')
    return document, binary


def accessor_values(document, binary, accessor_index):
    accessor = document['accessors'][accessor_index]
    view = document['bufferViews'][accessor['bufferView']]
    component_formats = {5121: ('B', 1), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
    component_format, component_size = component_formats[accessor['componentType']]
    type_width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[accessor['type']]
    stride = view.get('byteStride', component_size * type_width)
    base = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
    values = []
    for index in range(accessor['count']):
        offset = base + index * stride
        items = struct.unpack_from(f'<{type_width}{component_format}', binary, offset)
        values.append(items[0] if type_width == 1 else items)
    return values


def primitive_triangles(document, binary, primitive, world_matrix):
    positions = accessor_values(document, binary, primitive['attributes']['POSITION'])
    vertices = [transform_point(world_matrix, point) for point in positions]
    if 'indices' in primitive:
        indices = accessor_values(document, binary, primitive['indices'])
    else:
        indices = list(range(len(vertices)))

    mode = primitive.get('mode', 4)
    if mode == 4:
        triangles = zip(indices[0::3], indices[1::3], indices[2::3])
    elif mode == 5:
        triangles = (
            (indices[index], indices[index + 1], indices[index + 2])
            if index % 2 == 0
            else (indices[index + 1], indices[index], indices[index + 2])
            for index in range(len(indices) - 2)
        )
    elif mode == 6:
        triangles = ((indices[0], indices[index], indices[index + 1]) for index in range(1, len(indices) - 1))
    else:
        return []
    return [(vertices[a], vertices[b], vertices[c]) for a, b, c in triangles]


def collect_triangles(document, binary):
    scene_index = document.get('scene', 0)
    scene = document.get('scenes', [{}])[scene_index]
    nodes = document.get('nodes', [])
    meshes = document.get('meshes', [])
    triangles = []

    def visit(node_index, parent_matrix):
        node = nodes[node_index]
        world_matrix = multiply_matrix(parent_matrix, node_matrix(node))
        if 'mesh' in node:
            for primitive in meshes[node['mesh']]['primitives']:
                color = (0.75, 0.79, 0.86, 1)
                material_index = primitive.get('material')
                if material_index is not None:
                    material = document.get('materials', [])[material_index]
                    color = tuple(material.get('pbrMetallicRoughness', {}).get('baseColorFactor', color))
                for points in primitive_triangles(document, binary, primitive, world_matrix):
                    triangles.append((points, color))
        for child in node.get('children', []):
            visit(child, world_matrix)

    identity = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    for root in scene.get('nodes', []):
        visit(root, identity)
    return triangles


def render_svg(model_path):
    document, binary = read_glb(model_path)
    triangles = collect_triangles(document, binary)
    if not triangles:
        raise ValueError(f'{model_path.name} contains no triangle mesh')

    camera = normalize((4.5, 4.2, 6.5))
    forward = tuple(-value for value in camera)
    right = normalize(cross(forward, (0, 1, 0)))
    up = normalize(cross(right, forward))
    projected = []
    for points, color in triangles:
        view_points = [(dot(point, right), dot(point, up), dot(point, forward)) for point in points]
        projected.append((view_points, color))

    xs = [point[0] for points, _ in projected for point in points]
    ys = [point[1] for points, _ in projected for point in points]
    span_x = max(xs) - min(xs)
    span_y = max(ys) - min(ys)
    scale = min((WIDTH - MARGIN * 2) / max(span_x, 1e-6), (HEIGHT - MARGIN * 2) / max(span_y, 1e-6))
    center_x = (min(xs) + max(xs)) / 2
    center_y = (min(ys) + max(ys)) / 2

    light = normalize((-0.45, 0.8, 0.65))
    faces = []
    for points, color in projected:
        screen_points = [(WIDTH / 2 + (x - center_x) * scale, HEIGHT / 2 - (y - center_y) * scale, depth) for x, y, depth in points]
        area = abs(sum(
            screen_points[index][0] * screen_points[(index + 1) % 3][1]
            - screen_points[(index + 1) % 3][0] * screen_points[index][1]
            for index in range(3)
        )) / 2
        if area < 0.12:
            continue

        a, b, c = points
        normal = normalize(cross(tuple(b[i] - a[i] for i in range(3)), tuple(c[i] - a[i] for i in range(3))))
        brightness = 0.42 + 0.58 * max(0, dot(normal, light))
        rgb = tuple(max(0, min(255, round(channel * brightness * 255))) for channel in color[:3])
        fill = f'#{rgb[0]:02x}{rgb[1]:02x}{rgb[2]:02x}'
        faces.append((sum(point[2] for point in screen_points) / 3, area, screen_points, fill, color[3]))

    if len(faces) > MAX_TRIANGLES:
        faces = sorted(faces, key=lambda face: face[1], reverse=True)[:MAX_TRIANGLES]
    faces.sort(key=lambda face: face[0], reverse=True)

    polygons = []
    for _, _, points, fill, opacity in faces:
        coordinates = ' '.join(f'{x:.1f},{y:.1f}' for x, y, _ in points)
        alpha = f' fill-opacity="{opacity:.2f}"' if opacity < 1 else ''
        polygons.append(f'<polygon points="{coordinates}" fill="{fill}"{alpha}/>' )
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" '
        f'role="img" aria-label="2D prikaz modela aviona">'
        + ''.join(polygons)
        + '</svg>'
    )
    return svg, len(faces)


def main():
    for filename in MODELS:
        model_path = ASSETS / filename
        svg, face_count = render_svg(model_path)
        preview_path = model_path.with_name(f'{model_path.stem}-preview.svg')
        preview_path.write_text(svg, encoding='utf-8')
        print(f'{preview_path.name}: {face_count} faces, {preview_path.stat().st_size} bytes')


if __name__ == '__main__':
    main()