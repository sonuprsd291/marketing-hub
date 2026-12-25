import test from 'node:test';
import assert from 'node:assert/strict';
import { clientOptionNodes } from '../components/client-options.tsx';

// The Hub's Select reads its choices from the <option>/<optgroup> elements it is handed.
// A wrapper component would hide them and leave the menu empty, so the helper must return those elements directly.
test('client pickers get real option elements, grouped by client', () => {
  const b = (id, name, clientGroup = null) => ({ id, name, clientGroup });
  const nodes = clientOptionNodes([b('1', 'Gable Top Pak'), b('2', 'Kevala Niru', 'Gable Top Pak'), b('3', 'Lass Natural')]).flat();
  assert.deepEqual(nodes.map((n) => n.type), ['optgroup', 'option']);
  assert.equal(nodes[0].props.label, 'Gable Top Pak');
  assert.deepEqual(nodes[0].props.children.map((o) => [o.type, o.props.value, o.props.children]), [['option', '1', 'Gable Top Pak'], ['option', '2', 'Kevala Niru']]);
  assert.deepEqual([nodes[1].props.value, nodes[1].props.children], ['3', 'Lass Natural']);
});

test('the business named after the client comes first in its group', () => {
  const [group] = clientOptionNodes([
    { id: '1', name: 'NSS Laptop Parts', clientGroup: 'NSS Laptop Service Center' }, { id: '2', name: 'NSS Laptop Service Center', clientGroup: null },
  ]);
  assert.deepEqual(group.props.children.map((o) => o.props.children), ['NSS Laptop Service Center', 'NSS Laptop Parts']);
});
