#!/usr/bin/env python3
"""KEY-688: stores an ONNX model's float32 weights as float16 while it still computes in float32.

Each large float32 weight becomes a float16 weight plus a Cast back to float32 under the original name, so every
operator sees exactly the inputs it saw before, only with the weights rounded to float16. This is the same idea as
Waraqa's own "fp16w" reader export. KEY-688: setup-pdf-engine.ps1 runs it on Waraqa's 172 MB layout model; the
result is 86 MB, always the same bytes (its SHA-256 is pinned there), and gave byte-identical text on all 18
benchmark pages. Needs onnx (requirements-model-tools.txt, installed in the build venv only, never shipped).

Usage: waraqa-fp16-weights.py <in.onnx> <out.onnx> [--min-elements 1024]
"""
from __future__ import annotations

import argparse

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


def convert(source: str, target: str, min_elements: int) -> dict:
    model = onnx.load(source)
    graph = model.graph
    kept, casts, converted, before, after = [], [], 0, 0, 0
    for weight in graph.initializer:
        array = numpy_helper.to_array(weight)
        before += array.nbytes
        if weight.data_type == TensorProto.FLOAT and array.size >= min_elements:
            half = numpy_helper.from_array(array.astype(np.float16), weight.name + "__fp16")
            kept.append(half)
            casts.append(helper.make_node("Cast", [half.name], [weight.name], to=TensorProto.FLOAT, name=weight.name + "__cast"))
            converted += 1
            after += array.size * 2
        else:
            kept.append(weight)
            after += array.nbytes
    del graph.initializer[:]
    graph.initializer.extend(kept)
    nodes = list(graph.node)
    del graph.node[:]
    graph.node.extend(casts + nodes)
    onnx.checker.check_model(model)
    onnx.save(model, target)
    return {"converted": converted, "weightsMBBefore": round(before / 2**20, 1), "weightsMBAfter": round(after / 2**20, 1)}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source")
    parser.add_argument("target")
    parser.add_argument("--min-elements", type=int, default=1024)
    args = parser.parse_args()
    print(convert(args.source, args.target, args.min_elements))


if __name__ == "__main__":
    main()
