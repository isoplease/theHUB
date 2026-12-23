import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addLinkGroup,
  addLinkToGroup,
  maskEmail,
  MAX_LINK_GROUPS,
  removeLinkFromGroup,
  removeLinkGroup,
  renameLinkGroup,
  sanitizeLinkGroups,
  SharedLinksLimitError,
} from '../src/services/sharedLinks.ts';

test('sanitizeLinkGroups drops malformed groups and unsafe links', () => {
  const groups = sanitizeLinkGroups([
    { id: 'g1', name: ' Security ', links: [
      { id: 'l1', title: 'Quad9', url: 'https://dns.quad9.net/dns-query' },
      { id: 'l2', title: 'Bad', url: 'javascript:alert(1)' },
      { id: 'l3', title: 'File', url: 'file:///C:/Windows' },
      { id: 'l1', title: 'Duplicate', url: 'https://example.com' },
      { id: 'l4', url: 'example.org' },
    ] },
    { id: 'g1', name: 'Duplicate group', links: [] },
    { id: 'bad id!', name: 'Bad', links: [] },
    { id: 'g2', name: '', links: [] },
    'nonsense',
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].name, 'Security');
  assert.deepEqual(groups[0].links.map((link) => link.id), ['l1', 'l4']);
  assert.equal(groups[0].links[1].title, 'example.org');
  assert.equal(groups[0].links[1].url, 'https://example.org/');
  assert.deepEqual(sanitizeLinkGroups(undefined), []);
});

test('group and link operations', () => {
  let groups = addLinkGroup([], 'g1', '  Security  ');
  groups = addLinkToGroup(groups, 'g1', 'l1', 'dns.quad9.net', '');
  assert.equal(groups[0].links[0].title, 'dns.quad9.net');
  groups = renameLinkGroup(groups, 'g1', 'Güvenlik');
  assert.equal(groups[0].name, 'Güvenlik');
  assert.throws(() => addLinkToGroup(groups, 'g1', 'l2', 'ftp://example.com', ''));
  assert.throws(() => addLinkToGroup(groups, 'missing', 'l2', 'https://example.com', ''));
  groups = removeLinkFromGroup(groups, 'g1', 'l1');
  assert.equal(groups[0].links.length, 0);
  assert.equal(removeLinkGroup(groups, 'g1').length, 0);
});

test('group limit', () => {
  let groups = addLinkGroup([], 'g0', 'G0');
  for (let index = 1; index < MAX_LINK_GROUPS; index += 1) groups = addLinkGroup(groups, `g${index}`, `G${index}`);
  assert.throws(() => addLinkGroup(groups, 'extra', 'Extra'), SharedLinksLimitError);
});

test('maskEmail hides the end of the address', () => {
  assert.equal(maskEmail('someone.example@gmail.com'), 'so...@gmail.com');
  assert.equal(maskEmail('ab@gmail.com'), 'ab@gmail.com');
  assert.equal(maskEmail('a@b.co'), 'a@b.co');
});

test('groups move up and down', async () => {
  const { moveLinkGroup } = await import('../src/services/sharedLinks.ts');
  const groups = [{ id: 'a', name: 'A', links: [] }, { id: 'b', name: 'B', links: [] }, { id: 'c', name: 'C', links: [] }];
  assert.deepEqual(moveLinkGroup(groups, 'c', -1).map((group) => group.id), ['a', 'c', 'b']);
  assert.deepEqual(moveLinkGroup(groups, 'a', 1).map((group) => group.id), ['b', 'a', 'c']);
  assert.deepEqual(moveLinkGroup(groups, 'a', -1).map((group) => group.id), ['a', 'b', 'c']);
  assert.deepEqual(moveLinkGroup(groups, 'c', 1).map((group) => group.id), ['a', 'b', 'c']);
});
