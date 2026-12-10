import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  compressImageForUpload,
  computeTargetDimensions,
  rewriteExtension,
  shouldUseCompressed,
} from '../../lib/image-compress.mjs';

test('computeTargetDimensions preserves aspect ratio within 1600px max edge', () => {
  assert.deepEqual(computeTargetDimensions(1200, 900), { width: 1200, height: 900, resized: false });
  assert.deepEqual(computeTargetDimensions(1600, 1600), { width: 1600, height: 1600, resized: false });
  assert.deepEqual(computeTargetDimensions(4000, 3000), { width: 1600, height: 1200, resized: true });
  assert.deepEqual(computeTargetDimensions(2000, 4000), { width: 800, height: 1600, resized: true });
  assert.throws(() => computeTargetDimensions(0, 100));
});

test('rewriteExtension aligns filename extension with output mime type', () => {
  assert.equal(rewriteExtension('IMG_001.PNG', 'image/webp'), 'IMG_001.webp');
  assert.equal(rewriteExtension('photo.jpeg', 'image/webp'), 'photo.webp');
  assert.equal(rewriteExtension('avatar', 'image/jpeg'), 'avatar.jpg');
  assert.equal(rewriteExtension('doc.pdf', 'application/pdf'), 'doc.pdf');
});

test('shouldUseCompressed keeps original when compressed is larger unless exceeding 4096px', () => {
  assert.equal(shouldUseCompressed({ origWidth: 800, origHeight: 600, origSize: 50000, compressedSize: 12000 }), true);
  assert.equal(shouldUseCompressed({ origWidth: 100, origHeight: 100, origSize: 500, compressedSize: 700 }), false);
  assert.equal(shouldUseCompressed({ origWidth: 5000, origHeight: 3000, origSize: 5000, compressedSize: 6000 }), true);
  assert.equal(shouldUseCompressed({ origWidth: 800, origHeight: 600, origSize: 50000, compressedSize: 0 }), false);
});

test('compressImageForUpload passes through PDFs and non-browser environments safely', async () => {
  const pdf = { name: 'a.pdf', type: 'application/pdf', size: 1024 };
  assert.equal(await compressImageForUpload(pdf, 'post_pdf'), pdf);
  const img = { name: 'a.png', type: 'image/png', size: 1024 };
  assert.equal(await compressImageForUpload(img, 'post_image'), img);
});
