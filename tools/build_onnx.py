#!/usr/bin/env python3
"""Build an ONNX model (dynamic batch) from weights extracted out of the
keras-js model_v2.bin (see extract_weights.js). Layout is converted from
Keras NHWC/HWIO to ONNX NCHW/OIHW. BatchNorm uses epsilon=0.001 (Keras
default, as in the original model config)."""
import json
import numpy as np
import onnx
from onnx import helper, TensorProto, numpy_helper

HERE = __file__.rsplit('/', 1)[0]
weights = {e['name']: {w['name']: np.array(w['data'], dtype=np.float32).reshape(w['shape'])
                       for w in e['weights']}
           for e in json.load(open(f'{HERE}/weights.json'))}

inits = []
nodes = []

def add_init(name, arr):
    inits.append(numpy_helper.from_array(np.ascontiguousarray(arr), name))
    return name

x = 'input_1'  # [N, 1, 64, 64]
blocks = [
    ('conv2d_1', 'batch_normalization_1'),
    ('conv2d_2', 'batch_normalization_2'),
    ('conv2d_3', 'batch_normalization_3'),
    ('conv2d_4', 'batch_normalization_4'),
]
for i, (conv_name, bn_name) in enumerate(blocks, 1):
    cw = weights[conv_name]['kernel']          # [kh, kw, in, out] HWIO
    cw = np.transpose(cw, (3, 2, 0, 1))        # -> OIHW
    cb = weights[conv_name]['bias']
    w_name = add_init(f'{conv_name}_W', cw)
    b_name = add_init(f'{conv_name}_b', cb)
    conv_out = f'conv{i}_out'
    nodes.append(helper.make_node('Conv', [x, w_name, b_name], [conv_out],
                                  pads=[1, 1, 1, 1], strides=[1, 1], dilations=[1, 1],
                                  kernel_shape=[3, 3], name=f'conv{i}'))
    bn = weights[bn_name]
    s_name = add_init(f'bn{i}_scale', bn['gamma'])
    bb_name = add_init(f'bn{i}_B', bn['beta'])
    m_name = add_init(f'bn{i}_mean', bn['moving_mean'])
    v_name = add_init(f'bn{i}_var', bn['moving_variance'])
    bn_out = f'bn{i}_out'
    nodes.append(helper.make_node('BatchNormalization',
                                  [conv_out, s_name, bb_name, m_name, v_name], [bn_out],
                                  epsilon=0.001, name=f'bn{i}'))
    relu_out = f'relu{i}_out'
    nodes.append(helper.make_node('Relu', [bn_out], [relu_out], name=f'relu{i}'))
    pool_out = f'pool{i}_out'
    nodes.append(helper.make_node('MaxPool', [relu_out], [pool_out],
                                  kernel_shape=[2, 2], strides=[2, 2], dilations=[1, 1],
                                  pads=[0, 0, 0, 0], name=f'pool{i}'))
    x = pool_out

# Keras Flatten on NHWC flattens in (h, w, c) order; transpose NCHW -> NHWC first.
nodes.append(helper.make_node('Transpose', [x], ['nhwc_out'], perm=[0, 2, 3, 1], name='to_nhwc'))
shape_name = add_init('flat_shape', np.array([-1, 2048], dtype=np.int64))
nodes.append(helper.make_node('Reshape', ['nhwc_out', shape_name], ['flat_out'], name='flatten'))
dk = weights['predictions']['kernel']          # [2048, 411]; Gemm transB=0 wants B as [in, out]
dw_name = add_init('dense_W', dk)
db_name = add_init('dense_b', weights['predictions']['bias'])
nodes.append(helper.make_node('Gemm', ['flat_out', dw_name, db_name], ['dense_out'],
                              alpha=1.0, beta=1.0, transB=0, name='dense'))
nodes.append(helper.make_node('Softmax', ['dense_out'], ['predictions'], axis=1, name='softmax'))

graph = helper.make_graph(
    nodes, 'deepaa_light',
    [helper.make_tensor_value_info('input_1', TensorProto.FLOAT, ['N', 1, 64, 64])],
    [helper.make_tensor_value_info('predictions', TensorProto.FLOAT, ['N', 411])],
    inits)
model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 13)])
model.ir_version = 8
onnx.checker.check_model(model)
out_path = f'{HERE}/../docs/model/model.onnx'
onnx.save(model, out_path)
print('saved', out_path)
