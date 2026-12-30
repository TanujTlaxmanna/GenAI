"""Reference values from Lcapy 1.26 and SymPy 1.14.0. This is a development fixture."""

import cmath
import json
import math
from importlib.metadata import version

from lcapy import Circuit, s


if version("lcapy") != "1.26" or version("sympy") != "1.14.0":
    raise SystemExit("Expected lcapy==1.26 and sympy==1.14.0.")

divider = Circuit("V1 1 0 5\nR1 1 2 1000\nR2 2 0 1000")
step = Circuit("V1 1 0 step 5\nR1 1 2 1000\nC1 2 0 1e-6")
filter_netlist = Circuit("R1 1 2 1000\nC1 2 0 1e-6")
response = filter_netlist.transfer("1", "0", "2", "0")
cutoff = complex(response.sympy.subs(s.sympy, 1000j))

print(json.dumps({
    "divider": float(divider.R2.v.evaluate(0)),
    "transientAt1ms": float(step.C1.v.evaluate(0.001)),
    "cutoffMagnitude": abs(cutoff),
    "cutoffPhaseDegrees": math.degrees(cmath.phase(cutoff)),
}))
