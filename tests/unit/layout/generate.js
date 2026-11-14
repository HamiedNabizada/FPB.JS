// tests/unit/layout/generate.js
/**
 * Synthetic FPB models for the timing checks of the layouter: operators in a
 * rough sequence, states between them, a few rework loops, resources used by
 * one to three operators, optionally decomposed operators. Seeded.
 */
export function makeModel({ ops = 60, states = 150, resources = 30, backEdges = 3, seed = 1, children = 0, name = 'Big process' } = {}) {
  let s = seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const data = [];
  const inner = [];
  const top = [];
  const opIds = [];
  for (let i = 0; i < ops; i++) {
    const id = `op${i}`;
    opIds.push(id);
    data.push({ $type: 'fpb:ProcessOperator', id, name: `Operator ${i}` });
    inner.push(id);
  }
  const stateIds = [];
  const types = ['fpb:Product', 'fpb:Energy', 'fpb:Information'];
  for (let i = 0; i < states; i++) {
    const id = `st${i}`;
    stateIds.push(id);
    data.push({ $type: pick(types), id, name: `State number ${i}` });
    inner.push(id);
  }
  let f = 0;
  const flow = (a, b, type = 'fpb:Flow') => {
    const id = `fl${f++}`;
    data.push({ $type: type, id, sourceRef: a, targetRef: b });
    inner.push(id);
  };
  // operators in a rough sequence; states distributed: each state is output of op k and input of op k+d
  // first some pure inputs and outputs
  const nIn = Math.floor(states * 0.25);
  const nOut = Math.floor(states * 0.2);
  stateIds.forEach((st, i) => {
    if (i < nIn) {
      flow(st, pick(opIds));
    } else if (i < nIn + nOut) {
      flow(pick(opIds), st);
    } else {
      const a = Math.floor(rnd() * (ops - 1));
      const b = Math.min(ops - 1, a + 1 + Math.floor(rnd() * 6));
      flow(opIds[a], st, rnd() < 0.15 ? 'fpb:ParallelFlow' : 'fpb:Flow');
      flow(st, opIds[b], rnd() < 0.1 ? 'fpb:AlternativeFlow' : 'fpb:Flow');
    }
  });
  // rework loops: state from late op back to early op
  for (let i = 0; i < backEdges; i++) {
    const st = stateIds[nIn + nOut + i];
    const late = opIds[ops - 1 - i];
    flow(st, opIds[i]);
    flow(late, st);
  }
  const sl = { $type: 'fpb:SystemLimit', id: 'sl', name, elementsContainer: inner };
  data.push(sl);
  top.push('sl');
  for (let i = 0; i < resources; i++) {
    const id = `tr${i}`;
    data.push({ $type: 'fpb:TechnicalResource', id, name: `Resource ${i}` });
    top.push(id);
    const used = 1 + Math.floor(rnd() * 3);
    for (let k = 0; k < used; k++) {
      const uid = `us${i}_${k}`;
      data.push({ $type: 'fpb:Usage', id: uid, sourceRef: pick(opIds), targetRef: id });
      top.push(uid);
    }
  }
  const entries = [{ $type: 'fpb:Project', name: 'P', entryPoint: 'proc' },
    { process: { $type: 'fpb:Process', id: 'proc', elementsContainer: top, isDecomposedProcessOperator: null }, elementDataInformation: data, elementVisualInformation: [] }];
  // children: decompose first `children` operators into a small child process each
  for (let c = 0; c < children; c++) {
    const op = data.find((d) => d.id === `op${c}`);
    const pid = `child${c}`;
    op.decomposedView = pid;
    const ins = data.filter((d) => d.targetRef === op.id && d.sourceRef && d.sourceRef.startsWith('st')).map((d) => d.sourceRef);
    const outs = data.filter((d) => d.sourceRef === op.id && d.targetRef && d.targetRef.startsWith('st')).map((d) => d.targetRef);
    const cd = [];
    const cin = [];
    [...ins, ...outs].forEach((id) => {
      const orig = data.find((d) => d.id === id);
      cd.push({ ...orig });
      cin.push(id);
    });
    const subOps = 6;
    for (let k = 0; k < subOps; k++) {
      cd.push({ $type: 'fpb:ProcessOperator', id: `${pid}_op${k}`, name: `Sub ${k}` });
      cin.push(`${pid}_op${k}`);
    }
    let cf = 0;
    const cflow = (a, b) => { const id = `${pid}_fl${cf++}`; cd.push({ $type: 'fpb:Flow', id, sourceRef: a, targetRef: b }); cin.push(id); };
    ins.forEach((id, k) => cflow(id, `${pid}_op${k % subOps}`));
    for (let k = 0; k < subOps - 1; k++) {
      const mid = `${pid}_st${k}`;
      cd.push({ $type: 'fpb:Product', id: mid, name: `Mid ${k}` });
      cin.push(mid);
      cflow(`${pid}_op${k}`, mid);
      cflow(mid, `${pid}_op${k + 1}`);
    }
    outs.forEach((id, k) => cflow(`${pid}_op${(subOps - 1 - (k % subOps))}`, id));
    cd.push({ $type: 'fpb:SystemLimit', id: `${pid}_sl`, name: `SL ${c}`, elementsContainer: cin });
    entries.push({ process: { $type: 'fpb:Process', id: pid, elementsContainer: [`${pid}_sl`], isDecomposedProcessOperator: op.id, parent: 'proc' }, elementDataInformation: cd, elementVisualInformation: [] });
  }
  return entries;
}
