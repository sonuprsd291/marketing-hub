import test from "node:test";
import assert from "node:assert/strict";
import { presign } from "../lib/s3-sign.ts";
import { fromIndiaInput, guessKind, indiaInput, indiaTime, indiaWords, kindProblem, outsideStatus, postVersion, sniffPostFile, timePassed, uploadProblem } from "../lib/post-rules.ts";
import { cleanText, outcomeText, permissionText, Refused, Temporary, verdict } from "../lib/social-publish-rules.ts";

const MB = 1024 * 1024, sha = "a".repeat(64);
const pic = { role: "media", type: "image/jpeg", size: MB }, vid = { role: "media", type: "video/mp4", size: 20 * MB }, cover = { role: "cover", type: "image/jpeg", size: MB };

test("signed links match the example in AWS's own documentation", () => {
  const u = presign({ endpoint: "https://examplebucket.s3.amazonaws.com", bucket: "", region: "us-east-1", accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" }, "GET", "test.txt", 86400, {}, new Date("2013-05-24T00:00:00Z"));
  assert.ok(u.endsWith("X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"));
});
test("an upload link is https, for one file, type and size, for 30 minutes", () => {
  const u = new URL(presign({ endpoint: "https://s.test", bucket: "b", region: "auto", accessKeyId: "k", secretAccessKey: "s" }, "PUT", "posts/c/1.mp4", 1800, { "content-type": "video/mp4", "content-length": "5" }));
  assert.equal(u.pathname, "/b/posts/c/1.mp4"); assert.equal(u.searchParams.get("X-Amz-Expires"), "1800"); assert.equal(u.searchParams.get("X-Amz-SignedHeaders"), "content-length;content-type;host");
});
test("upload limits", () => {
  const ok = { content_type: "image/jpeg", size: 8 * MB, sha256: sha };
  assert.equal(uploadProblem(ok), null);
  assert.match(uploadProblem({ ...ok, size: 8 * MB + 1 }), /8 MB/);
  assert.equal(uploadProblem({ ...ok, content_type: "video/mp4", size: 300 * MB }), null);
  assert.match(uploadProblem({ ...ok, content_type: "video/mp4", size: 300 * MB + 1 }), /300 MB/);
  assert.match(uploadProblem({ ...ok, content_type: "image/png" }), /Only JPEG/);
  assert.match(uploadProblem({ ...ok, sha256: "x" }), /sha256/);
  assert.match(uploadProblem({ ...ok, size: 0 }), /empty/);
});
test("the real file type is read from the first bytes", () => {
  assert.equal(sniffPostFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffPostFile(Buffer.from("\0\0\0\x18ftypmp42")), "video/mp4");
  assert.equal(sniffPostFile(Buffer.from("<html></html>")), null);
});
test("which files fit which kind", () => {
  const fb = ["facebook"], both = ["facebook", "instagram"], n = (f, c) => Array(c).fill(f);
  assert.equal(kindProblem("reel", [vid, cover], both), null);
  assert.ok(kindProblem("reel", [vid, vid], both)); assert.ok(kindProblem("reel", [pic], both)); assert.ok(kindProblem("reel", [vid, cover, cover], both));
  assert.equal(kindProblem("carousel", n(pic, 10), both), null); assert.ok(kindProblem("carousel", [pic], both)); assert.ok(kindProblem("carousel", n(pic, 11), both)); assert.ok(kindProblem("carousel", [pic, vid], both));
  assert.equal(kindProblem("picture", [pic], both), null); assert.ok(kindProblem("picture", [pic, pic], both)); assert.match(kindProblem("picture", [pic, cover], both), /Only a Reel/);
  assert.equal(kindProblem("story", [pic, vid], both), null); assert.ok(kindProblem("story", [], both)); assert.ok(kindProblem("story", n(pic, 11), both));
  assert.match(kindProblem("story", [{ ...vid, size: 101 * MB }], both), /100 MB/); assert.equal(kindProblem("story", [{ ...vid, size: 101 * MB }], fb), null);
  assert.equal(kindProblem("text", [], fb), null); assert.ok(kindProblem("text", [], both)); assert.ok(kindProblem("text", [pic], fb));
  assert.deepEqual([[vid], [pic], [pic, pic], []].map(guessKind), ["reel", "picture", "carousel", null]);
});
test("times are read as India time, whatever the server's zone", () => {
  assert.equal(indiaTime("2027-01-05", "10:30").toISOString(), "2027-01-05T05:00:00.000Z");
  assert.equal(indiaTime("2027-01-05", "00:15").toISOString(), "2027-01-04T18:45:00.000Z");
  assert.equal(indiaTime("2027-02-30", "10:30"), null); assert.equal(indiaTime("2027-01-05", "25:00"), null); assert.equal(indiaTime("", ""), null);
  const d = fromIndiaInput("2027-01-05T10:30"); assert.equal(indiaInput(d), "2027-01-05T10:30");
  assert.match(indiaWords(d), /5 Jan,? 2027.*10:30/i);
  assert.equal(timePassed(new Date(1000), new Date(2000)), false); assert.equal(timePassed(new Date(0), new Date(120000)), true);
});
test("a changed post has another version; a new time alone does not", () => {
  const p = { content: "a", platforms: ["facebook", "instagram"], imageUrl: null, link: null, kind: "carousel", media: [{ id: "1", role: "media" }, { id: "2", role: "media" }] };
  assert.equal(postVersion(p), postVersion({ ...p, platforms: ["instagram", "facebook"], scheduledAt: new Date() }));
  assert.notEqual(postVersion(p), postVersion({ ...p, content: "b" })); assert.notEqual(postVersion(p), postVersion({ ...p, media: [...p.media].reverse() }));
  assert.equal(outsideStatus("draft"), "needs_approval"); assert.equal(outsideStatus("scheduled"), "scheduled");
});
test("errors become one plain sentence, and only passing ones are tried again", () => {
  const api = (o) => Object.assign(new Error("[meta] 400: (#100) raw"), { status: 400, ...o });
  assert.deepEqual(verdict("instagram", api({ subcode: 2207026 })), { kind: "refused", text: "Instagram did not accept the video. Its format is not supported." });
  assert.equal(verdict("facebook", api({ code: 2 })).kind, "temporary"); assert.equal(verdict("facebook", api({ status: 503 })).kind, "temporary");
  assert.equal(verdict("facebook", Object.assign(new Error("x"), { name: "TimeoutError" })).kind, "temporary"); assert.equal(verdict("facebook", new Temporary("t")).kind, "temporary");
  assert.equal(verdict("facebook", api({ code: 200 })).kind, "permission"); assert.equal(verdict("facebook", new Refused("no")).kind, "refused");
  assert.match(verdict("facebook", api({ code: 190 })).text, /sign-in to Meta has ended/);
  assert.match(permissionText("instagram", ["instagram_content_publish"]), /needs the Meta permission instagram_content_publish/);
  assert.equal(outcomeText(["facebook"], ["Instagram did not accept the video."]), "Posted on Facebook. Instagram did not accept the video.");
  assert.equal(cleanText("[meta] 400: (#1) bad https://s.test/f?X-Amz-Signature=abc and EAABsecret"), "bad [link] and [hidden]");
});
