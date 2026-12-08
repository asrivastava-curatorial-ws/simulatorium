import test from 'node:test';
import assert from 'node:assert/strict';
import { scenario, Session, Repo, merge3, diffLines, lcs } from '../web/sims/git/engine.js';
import { words, options, table, hash7, sed } from '../web/runtime/shell.js';
import { parseYaml } from '../web/runtime/yaml.js';

const run = (s, ...cmds) => cmds.map((c) => s.run(c).map((l) => l[0]).join('\n')).pop();
const errs = (s, cmd) => s.run(cmd).filter((l) => l[1] === 'err').map((l) => l[0]).join('\n');

test('command-line helpers and the YAML reader', () => {
  assert.deepEqual(words('git commit -m "first \\"real\\" one" a\\ b'), ['git', 'commit', '-m', 'first "real" one', 'a b']); assert.deepEqual(words("echo 'x y'>>f"), ['echo', 'x y', '>>', 'f']); assert.throws(() => words('echo "open'));
  assert.deepEqual(options(['-am', 'msg', '--amend', 'x'], { flags: ['a', 'amend'], values: ['m'] }), { _: ['x'], a: true, m: 'msg', amend: true });
  assert.deepEqual(options(['-p', '80:80', '--name=web', 'nginx', '-g', 'x'], { values: ['p', 'name'], many: ['p'] }, { stopAtPositional: true }), { _: ['nginx', '-g', 'x'], p: ['80:80'], name: 'web' }); assert.throws(() => options(['--bogus'], {}));
  assert.equal(sed('s/a/b/', 'aa\naxa\n'), 'ba\nbxa\n'); assert.equal(sed('s/a/b/g', 'aa\n'), 'bb\n'); assert.equal(sed('s|/usr|[&]|', 'x /usr y'), 'x [/usr] y'); assert.equal(sed('s/\\(.\\)b/\\1/', 'ab') , 'ab'); assert.equal(sed('s/(a)(b)/\\2\\1/', 'ab'), 'ba'); assert.throws(() => sed('x', 'a')); assert.throws(() => sed('s/a/b', 'a'));
  assert.equal(table([['A', 'B'], ['long', 'x']])[0], 'A      B'); assert.equal(hash7('a').length, 7); assert.notEqual(hash7('ab'), hash7('ba'));
  const y = parseYaml('a: 1\nb:\n  - x\n  - k: v\n    n: [1, 2]\nc: { d: "e f" }\n---\nz: true # note\n'); assert.deepEqual(y, [{ a: 1, b: ['x', { k: 'v', n: [1, 2] }], c: { d: 'e f' } }, { z: true }]); assert.throws(() => parseYaml('a: 1\n   bad'));
});
test('three-way merge of text', () => {
  assert.deepEqual(lcs(['a', 'b', 'c'], ['a', 'c']), [[0, 0], [2, 1]]); assert.deepEqual(diffLines('a\nb\n', 'a\nc\n'), [[' ', 'a'], ['-', 'b'], ['+', 'c']]);
  assert.deepEqual(merge3('a\nb\nc\n', 'a\nB\nc\n', 'a\nb\nc\nd\n'), { text: 'a\nB\nc\nd\n', conflict: false }, 'changes in different places combine');
  assert.deepEqual(merge3('a\nb\n', 'a\nX\n', 'a\nX\n'), { text: 'a\nX\n', conflict: false }, 'the same change on both sides is no conflict');
  const c = merge3('a\nb\n', 'a\nX\n', 'a\nY\n', 'side'); assert.ok(c.conflict); assert.equal(c.text, 'a\n<<<<<<< HEAD\nX\n=======\nY\n>>>>>>> side\n');
  assert.deepEqual(merge3('', 'new\n', ''), { text: 'new\n', conflict: false }); assert.deepEqual(merge3('a\nb\nc\n', 'a\nc\n', 'a\nb\nc\n'), { text: 'a\nc\n', conflict: false }, 'a deletion on one side is kept');
});
test('the three areas: working folder, staging area, history', () => {
  const s = scenario('empty'); assert.match(run(s, 'git status'), /not a git repository/); run(s, 'git init'); assert.match(run(s, 'git status'), /Untracked files:[\s\S]*README\.md[\s\S]*notes\.txt/);
  run(s, 'git add README.md'); let st = s.repo.status(); assert.deepEqual(st.staged, [['new file', 'README.md']]); assert.deepEqual(st.untracked, ['notes.txt']);
  assert.match(run(s, 'git commit -m "First"'), /\[main \(root-commit\) [0-9a-f]{7}\] First/); assert.deepEqual(Object.keys(s.repo.tree(s.repo.head)), ['README.md']);
  run(s, 'git add .', 'git commit -m "Notes"', 'echo "- sleep" >> notes.txt'); st = s.repo.status(); assert.deepEqual(st.unstaged, [['modified', 'notes.txt']]); assert.match(run(s, 'git diff'), /\+- sleep/); assert.equal(run(s, 'git diff --staged'), '');
  run(s, 'git add notes.txt'); assert.match(run(s, 'git diff --staged'), /\+- sleep/); run(s, 'git restore --staged notes.txt'); assert.equal(s.repo.status().staged.length, 0); run(s, 'git restore notes.txt'); assert.ok(s.repo.status().clean);
  run(s, 'echo x > notes.txt'); assert.match(run(s, 'git commit -m "no"'), /no changes added to commit/); run(s, 'git commit -am "Replace notes"'); assert.equal(s.repo.tree(s.repo.head)['notes.txt'], 'x\n'); assert.equal(s.repo.objects.size, 3);
  run(s, 'git commit --amend -m "Replace the notes"'); assert.equal(s.repo.get(s.repo.head).msg, 'Replace the notes'); assert.equal(s.repo.ancestors(s.repo.head).size, 3, 'amend replaces the last commit');
  run(s, 'git rm notes.txt', 'git commit -m "Drop notes"'); assert.ok(!('notes.txt' in s.repo.work)); assert.match(errs(s, 'git commit'), /^$/); assert.match(run(s, 'git log --oneline'), /^[0-9a-f]{7} \(HEAD -> main\) Drop notes\n/);
});
test('branches, fast-forward and true merges', () => {
  const s = scenario('project'), r = s.repo, base = r.head; assert.match(run(s, 'git status'), /up to date with 'origin\/main'[\s\S]*working tree clean/); assert.equal(r.ancestors(r.head).size, 4);
  run(s, 'git switch -c cafe', 'echo Coffee > cafe.txt', 'git add cafe.txt', 'git commit -m "Add the cafe"'); assert.equal(r.branch, 'cafe'); assert.equal(r.heads.main, base); run(s, 'git switch main'); assert.ok(!('cafe.txt' in r.work));
  assert.match(run(s, 'git merge cafe'), /Fast-forward/); assert.equal(r.heads.main, r.heads.cafe); assert.equal(r.get(r.head).parents.length, 1);
  assert.match(run(s, 'git merge origin/audio-tour'), /Merge made by/); const m = r.get(r.head); assert.equal(m.parents.length, 2); assert.ok('audio.txt' in r.work && 'cafe.txt' in r.work && /Space gallery/.test(r.work['exhibits.txt']));
  assert.match(run(s, 'git merge cafe'), /Already up to date/); assert.match(run(s, 'git branch -d cafe'), /Deleted branch cafe/); assert.match(errs(s, 'git branch -d main'), /Cannot delete/);
  run(s, 'git switch audio-tour'); assert.equal(r.upstream['audio-tour'], 'origin/audio-tour'); assert.ok(!('cafe.txt' in r.work)); run(s, 'git switch main');
  run(s, 'git switch -c other HEAD~1', 'echo z > z.txt', 'git add z.txt', 'git commit -m z', 'git switch main'); assert.match(run(s, 'git merge --no-ff other -m "Join"'), /Merge made/); assert.equal(r.get(r.head).msg, 'Join');
  assert.equal(r.resolve('HEAD^'), r.get(r.head).parents[0]); assert.equal(r.resolve(r.head.slice(0, 5)), r.head); assert.match(errs(s, 'git merge nowhere'), /unknown revision/);
  run(s, 'echo dirty >> README.md'); assert.match(errs(s, 'git switch audio-tour'), /^$/, 'a change to a file that is the same on both branches travels with you'); run(s, 'git switch main', 'git restore README.md');
  run(s, 'echo dirty >> audio.txt'); assert.match(errs(s, 'git switch other'), /would be overwritten by checkout/);
});
test('conflicts are found, marked, and resolved by hand', () => {
  const s = scenario('project'), r = s.repo; s.colleague('Longer hours', (t) => { t['hours.txt'] = 'Open every day\n09:00 to 19:00\n'; });
  run(s, 'echo "Open every day" > hours.txt', 'echo "10:00 to 17:00" >> hours.txt', 'git commit -am "Shorter hours"'); assert.match(errs(s, 'git push'), /rejected[\s\S]*fetch first/);
  assert.match(errs(s, 'git pull'), /CONFLICT \(content\): Merge conflict in hours\.txt/); assert.ok(r.merging); assert.equal(r.work['hours.txt'], 'Open every day\n<<<<<<< HEAD\n10:00 to 17:00\n=======\n09:00 to 19:00\n>>>>>>> origin/main\n');
  assert.match(run(s, 'git status'), /Unmerged paths:[\s\S]*both modified:\s+hours\.txt/); assert.match(errs(s, 'git commit -m x'), /unmerged files/); assert.match(errs(s, 'git switch -c x'), /resolve your current index/);
  run(s, 'echo "Open every day" > hours.txt', 'echo "09:00 to 18:00" >> hours.txt', 'git add hours.txt'); assert.match(run(s, 'git status'), /All conflicts fixed/); run(s, 'git commit'); assert.equal(r.merging, null); assert.equal(r.get(r.head).parents.length, 2);
  assert.match(run(s, 'git push'), /main -> main/); assert.equal(s.origin.heads.main, r.head); assert.equal(s.origin.tree(s.origin.heads.main)['hours.txt'], 'Open every day\n09:00 to 18:00\n');
  const t = scenario('project'); t.colleague('x', (tr) => { tr['hours.txt'] = 'changed\n'; }); run(t, 'echo mine > hours.txt', 'git commit -am mine', 'git pull'); assert.ok(t.repo.merging); run(t, 'git merge --abort'); assert.equal(t.repo.merging, null); assert.equal(t.repo.work['hours.txt'], 'mine\n'); assert.ok(t.repo.status().clean);
  const u = scenario('project'); u.colleague('Add a map', (tr) => { tr['map.txt'] = 'map\n'; }); run(u, 'echo more >> README.md', 'git commit -am "Readme"'); assert.match(run(u, 'git pull'), /Merge made by/); assert.ok('map.txt' in u.repo.work); assert.match(run(u, 'git push'), /main -> main/);
});
test('remotes: clone, fetch, pull, push', () => {
  const s = scenario('project'), r = s.repo; assert.deepEqual(Object.keys(r.remoteRefs.origin).sort(), ['audio-tour', 'main']); assert.match(run(s, 'git remote -v'), /origin\thttps:.*\(fetch\)/);
  assert.equal(run(s, 'git push'), 'Everything up-to-date'); const h = s.colleague('Add a map', (t) => { t['map.txt'] = 'map\n'; }); assert.ok(!r.objects.has(h));
  assert.match(run(s, 'git fetch'), /main\s+-> origin\/main/); assert.ok(r.objects.has(h)); assert.equal(r.remoteRefs.origin.main, h); assert.notEqual(r.head, h); assert.match(run(s, 'git status'), /behind 'origin\/main' by 1 commit/);
  assert.match(run(s, 'git pull'), /Fast-forward/); assert.equal(r.head, h); assert.ok('map.txt' in r.work);
  run(s, 'git switch -c feature', 'echo f > f.txt', 'git add .', 'git commit -m f'); assert.match(errs(s, 'git push'), /has no upstream branch/); assert.match(run(s, 'git push -u origin feature'), /\[new branch\][\s\S]*set up to track/); assert.equal(s.origin.heads.feature, r.head);
  run(s, 'git switch main', 'echo a >> README.md', 'git commit -am a', 'git push', 'git reset --hard HEAD~1'); assert.match(errs(s, 'git push'), /non-fast-forward[\s\S]*behind/, 'a branch that is behind the server cannot push'); assert.match(run(s, 'git status'), /behind/);
  run(s, 'echo b >> README.md', 'git commit -am b'); assert.match(errs(s, 'git push'), /rejected[\s\S]*non-fast-forward/); assert.match(run(s, 'git push --force'), /forced update/); assert.equal(s.origin.heads.main, r.head);
  const e = scenario('empty'); run(e, 'git init', 'git add .', 'git commit -m one'); assert.match(errs(e, 'git push'), /does not appear to be a git repository/); run(e, 'git remote add origin https://example.org/x.git'); assert.match(run(e, 'git push -u origin main'), /new branch/); assert.equal(e.origin.heads.main, e.repo.head);
});
test('undoing: reset, revert, reflog, stash, cherry-pick, rebase, tags, detached HEAD', () => {
  const s = scenario('project'), r = s.repo, start = r.head; run(s, 'echo oops > exhibits.txt', 'git commit -am "Tidy"'); const bad = r.head;
  run(s, 'git reset --soft HEAD~1'); assert.equal(r.head, start); assert.deepEqual(r.status().staged, [['modified', 'exhibits.txt']]); run(s, 'git commit -m "Tidy again"', 'git reset HEAD~1'); assert.deepEqual(r.status().unstaged, [['modified', 'exhibits.txt']]);
  run(s, 'git reset --hard'); assert.ok(r.status().clean && /Space gallery/.test(r.work['exhibits.txt'])); assert.match(run(s, 'git reflog'), /reset: moving to/); run(s, `git reset --hard ${bad}`); assert.equal(r.head, bad, 'a commit left behind by reset can be reached again by its name');
  assert.match(run(s, 'git revert HEAD'), /Revert "Tidy"/); assert.ok(/Space gallery/.test(r.work['exhibits.txt'])); assert.equal(r.ancestors(r.head).size, 6);
  run(s, 'echo wip >> hours.txt'); assert.match(run(s, 'git stash'), /Saved working directory/); assert.ok(r.status().clean); run(s, 'git stash pop'); assert.match(r.work['hours.txt'], /wip/); run(s, 'git restore hours.txt');
  run(s, 'git tag v1.0'); assert.equal(r.tags['v1.0'], r.head); assert.match(run(s, 'git checkout HEAD~2'), /detached HEAD/); assert.equal(r.branch, null); run(s, 'git switch main');
  const pick = r.remoteRefs.origin['audio-tour']; run(s, `git cherry-pick ${r.get(pick).parents[0]}`); assert.equal(r.get(r.head).msg, 'Begin the audio tour'); assert.equal(r.get(r.head).parents.length, 1); assert.match(r.work['audio.txt'], /Press play/);
  const t = scenario('project'); t.colleague('Add a map', (tr) => { tr['map.txt'] = 'map\n'; }); run(t, 'echo mine > mine.txt', 'git add .', 'git commit -m "Mine"', 'git fetch'); assert.match(run(t, 'git rebase origin/main'), /Successfully rebased/);
  assert.equal(t.repo.get(t.repo.head).parents[0], t.repo.remoteRefs.origin.main, 'my commit now sits on top of the server\'s'); assert.equal(t.repo.get(t.repo.head).parents.length, 1); assert.ok('map.txt' in t.repo.work && 'mine.txt' in t.repo.work); assert.match(run(t, 'git push'), /main -> main/);
});
