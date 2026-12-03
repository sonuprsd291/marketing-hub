import test from 'node:test';
import assert from 'node:assert/strict';
import { clientOf, groupByClient, clientNames } from '../lib/client-groups.ts';

const b = (name, clientGroup = null) => ({ name, clientGroup });
const portfolio = [
  b('Gable Top Pak'), b('Not A Pet Bottle', 'Gable Top Pak'), b('Kevala Niru', 'gable top pak'),
  b('NSS Laptop Service Center'), b('NSS Laptop Parts', 'NSS Laptop Service Center'),
  b('Lass Natural'),
];

test('businesses are grouped under their client, clients and businesses sorted A–Z', () => {
  const groups = groupByClient(portfolio);
  assert.deepEqual(groups.map((g) => g.name), ['Gable Top Pak', 'Lass Natural', 'NSS Laptop Service Center']);
  assert.deepEqual(groups[0].businesses.map((x) => x.name), ['Gable Top Pak', 'Kevala Niru', 'Not A Pet Bottle']);
  assert.deepEqual(groups[2].businesses.map((x) => x.name), ['NSS Laptop Parts', 'NSS Laptop Service Center']);
  assert.equal(groups.reduce((n, g) => n + g.businesses.length, 0), 6);
});

test('a business with no group, or grouped under its own name, is its own client', () => {
  assert.equal(clientOf(b('Lass Natural')), 'Lass Natural');
  assert.equal(clientOf(b('Lass Natural', '  ')), 'Lass Natural');
  assert.equal(clientOf(b('Lass Natural', 'lass natural')), 'Lass Natural');
  assert.equal(clientOf(b('Kevala Niru', 'Gable Top Pak')), 'Gable Top Pak');
});

test('group names match case-insensitively and keep the spelling of the parent business', () => {
  const groups = groupByClient([b('kevala niru', 'GABLE TOP PAK'), b('Gable Top Pak')]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'Gable Top Pak');
  assert.deepEqual(clientNames([b('Not A Pet Bottle', 'Gable Top Pak'), b('Lass Natural')]), ['Gable Top Pak', 'Lass Natural']);
});

test('a client whose own business is not in the Hub still groups its businesses', () => {
  const groups = groupByClient([b('NSS Laptop Parts', 'NSS Group'), b('NSS Laptop Service Center', 'NSS Group')]);
  assert.deepEqual(groups, [{ name: 'NSS Group', businesses: [b('NSS Laptop Parts', 'NSS Group'), b('NSS Laptop Service Center', 'NSS Group')] }]);
});
