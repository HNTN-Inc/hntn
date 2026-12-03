import { test } from "node:test";
import assert from "node:assert/strict";
import { internalLinks, isPrivateIp } from "./crawl.ts";

test("private and local addresses are never fetched", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) assert.ok(isPrivateIp(ip), ip);
  for (const ip of ["8.8.8.8", "76.76.21.21", "2606:4700::1111"]) assert.ok(!isPrivateIp(ip), ip);
});

test("internal links: own domain only, useful pages first, no files or carts", () => {
  const html = `<a href="/blog/post-1">Post</a><a href="/services/plumbing">Plumbing</a><a href="https://www.x.ca/contact">Contact</a>
  <a href="https://evil.com/services">Other site</a><a href="/menu.pdf">PDF</a><a href="/cart">Cart</a><a href="tel:+1905">Call</a><a href="/services/plumbing/">dup</a>`;
  const links = internalLinks({ url: "https://x.ca/", html }, "x.ca");
  assert.deepEqual(links.map((l) => new URL(l).pathname), ["/contact", "/services/plumbing", "/blog/post-1"]);
});
