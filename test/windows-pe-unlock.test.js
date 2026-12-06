'use strict';

/**
 * Windows PE (Go amd64) 地区解锁单元测试。
 *
 * 夹具为手工构造的 PE32+ 镜像：ImageBase=0x400000，.text 与 .rdata 各自独立，
 * .rdata 中放入 Go 1.20+ 的 .gopclntab（textStart 为绝对 VA），
 * 并复用与 Linux ELF64 x64 夹具一致的 free-tier 分支机器码，
 * 用于验证 PE 容器解析、VA→文件偏移换算与补丁/回滚路径。
 */

const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.resolve(__dirname, '..');
const pe = require(path.join(ROOT, 'payload', 'dist', 'meter-pe.js'));
const cliUnlock = require(path.join(ROOT, 'payload', 'dist', 'meter-cli-unlock.js'));

const IMAGE_BASE = 0x400000;
const TEXT_RVA = 0x1000;
const TEXT_RAWP = 0x400;
const TEXT_SIZE = 0x1000;
const RDATA_RVA = 0x2000;
const RDATA_RAWP = 0x1400;
const RDATA_SIZE = 0x1000;

function writeSectionHeader(buf, off, { name, vsize, va, rawSize, rawPtr, characteristics }) {
  buf.write(name.padEnd(8, '\0'), off, 'ascii');
  buf.writeUInt32LE(vsize, off + 8);
  buf.writeUInt32LE(va, off + 12);
  buf.writeUInt32LE(rawSize, off + 16);
  buf.writeUInt32LE(rawPtr, off + 20);
  buf.writeUInt32LE(characteristics, off + 36);
}

/**
 * 构造带 authclient.ValidateAndOnboardAccount 的 Windows PE32+ amd64 夹具。
 */
function buildSyntheticWindowsCliX64(options = {}) {
  const buf = Buffer.alloc(0x2400, 0);

  // DOS 头 + PE 签名
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  buf.writeUInt32LE(0x80, 0x3c); // e_lfanew
  Buffer.from([0x50, 0x45, 0x00, 0x00]).copy(buf, 0x80);

  // COFF 头
  const coff = 0x84;
  buf.writeUInt16LE(0x8664, coff); // IMAGE_FILE_MACHINE_AMD64
  buf.writeUInt16LE(2, coff + 2); // NumberOfSections
  buf.writeUInt16LE(0xf0, coff + 16); // SizeOfOptionalHeader

  // PE32+ 可选头
  const opt = 0x98;
  buf.writeUInt16LE(0x20b, opt); // PE32+
  buf.writeBigUInt64LE(BigInt(IMAGE_BASE), opt + 24); // ImageBase
  buf.writeUInt32LE(0x3000, opt + 56); // SizeOfImage
  buf.writeUInt32LE(16, opt + 108); // NumberOfRvaAndSizes

  // 节表
  const secTable = opt + 0xf0;
  writeSectionHeader(buf, secTable, {
    name: '.text',
    vsize: TEXT_SIZE,
    va: TEXT_RVA,
    rawSize: TEXT_SIZE,
    rawPtr: TEXT_RAWP,
    characteristics: 0x60000020,
  });
  writeSectionHeader(buf, secTable + 40, {
    name: '.rdata',
    vsize: RDATA_SIZE,
    va: RDATA_RVA,
    rawSize: RDATA_SIZE,
    rawPtr: RDATA_RAWP,
    characteristics: 0x40000040,
  });

  // Go runtime.text 偏移（PE 中位于 .text 内 +0x80 处）；
  // textStartAtSectionStart 模拟 Go 在 Windows PE 上把 pcHeader.textStart 写 0 的真实情况。
  const goTextOff = options.textStartAtSectionStart ? TEXT_RAWP : TEXT_RAWP + 0x80;
  const goTextVA = options.textStartAtSectionStart ? 0 : IMAGE_BASE + TEXT_RVA + 0x80;

  // canary 函数 @ entryOff 0x040
  const canaryEntry = 0x40;
  const canaryOff = goTextOff + canaryEntry;
  Buffer.from('4883ec1031c04883c410c3', 'hex').copy(buf, canaryOff);

  // ValidateAndOnboardAccount @ entryOff 0x100
  const regEntry = 0x100;
  const regStart = goTextOff + regEntry;

  // Loop 1: allowedTiers (BREAK_ONLY)
  const alwTop = regStart + 0x20;
  buf[alwTop] = 0x48;
  buf[alwTop + 1] = 0xff;
  buf[alwTop + 2] = 0xc1;
  buf[alwTop + 3] = 0x7e;
  buf[alwTop + 4] = 0x29;
  const alwExit = alwTop + 0x2e;
  const alwCmp = alwTop + 0x10;
  Buffer.from('4983fa09', 'hex').copy(buf, alwCmp);
  buf[alwCmp + 4] = 0x75;
  buf[alwCmp + 5] = 0x18;
  Buffer.from('49ba667265652d746965', 'hex').copy(buf, alwCmp + 6);
  Buffer.from('41807b0872', 'hex').copy(buf, alwCmp + 16);
  buf[alwCmp + 21] = 0x75;
  buf.writeInt8(alwTop - (alwCmp + 23), alwCmp + 22);
  buf[alwCmp + 23] = 0xeb;
  buf.writeInt8(alwExit - (alwCmp + 25), alwCmp + 24);

  // Loop 2: ineligibleTiers (HAS_MATCH_BODY)
  const inelTop = regStart + 0x80;
  const inelExit = regStart + 0x180;
  buf[inelTop] = 0x48;
  buf[inelTop + 1] = 0xff;
  buf[inelTop + 2] = 0xc0;
  buf[inelTop + 3] = 0x0f;
  buf[inelTop + 4] = 0x8e;
  buf.writeInt32LE(inelExit - (inelTop + 9), inelTop + 5);
  const inelCmp = regStart + 0x100;
  const inelBranchOff = inelCmp + 4;
  Buffer.from('4983fb09', 'hex').copy(buf, inelCmp);
  buf[inelBranchOff] = 0x0f;
  buf[inelBranchOff + 1] = 0x85;
  buf.writeInt32LE(inelTop - (inelBranchOff + 6), inelBranchOff + 2);
  Buffer.from('49bb667265652d746965', 'hex').copy(buf, inelBranchOff + 6);
  Buffer.from('4d391a', 'hex').copy(buf, inelBranchOff + 16);
  buf[inelBranchOff + 19] = 0x0f;
  buf[inelBranchOff + 20] = 0x85;
  buf.writeInt32LE(inelTop - (inelBranchOff + 25), inelBranchOff + 21);
  Buffer.from('41807a0872', 'hex').copy(buf, inelBranchOff + 25);
  buf[inelBranchOff + 30] = 0x0f;
  buf[inelBranchOff + 31] = 0x85;
  buf.writeInt32LE(inelTop - (inelBranchOff + 36), inelBranchOff + 32);
  buf[inelBranchOff + 36] = 0x4d;
  buf[inelBranchOff + 37] = 0x85;
  buf[inelBranchOff + 38] = 0xe4;

  // .gopclntab 位于 .rdata，textStart 为绝对 VA
  const pclnOff = RDATA_RAWP;
  const fnNameOff = 0x100;
  const ftOff = 0x600;
  const funcs = [
    { eo: 0x000, name: 'internal/abi.(*RegArgs).Dump' },
    { eo: canaryEntry, name: 'google3/third_party/jetski/cli/model.SelectorModel.canaryFn' },
    {
      eo: regEntry,
      name: 'google3/third_party/jetski/language_server/auth_client/authclient.ValidateAndOnboardAccount',
    },
  ];
  Buffer.from([0xf1, 0xff, 0xff, 0xff, 0x00, 0x00, 0x01, 0x08]).copy(buf, pclnOff);
  buf.writeBigUInt64LE(BigInt(funcs.length), pclnOff + 8);
  buf.writeBigUInt64LE(BigInt(goTextVA), pclnOff + 24);
  buf.writeBigUInt64LE(BigInt(fnNameOff), pclnOff + 32);
  buf.writeBigUInt64LE(BigInt(ftOff), pclnOff + 64);

  const fnStart = pclnOff + fnNameOff;
  const ft = pclnOff + ftOff;
  const recBase = (funcs.length + 1) * 8 + 16;
  let cursor = 0;
  for (let i = 0; i < funcs.length; i++) {
    const nameBuf = Buffer.from(`${funcs[i].name}\0`, 'utf8');
    nameBuf.copy(buf, fnStart + cursor);
    const fo = recBase + i * 8;
    buf.writeUInt32LE(funcs[i].eo, ft + i * 8);
    buf.writeUInt32LE(fo, ft + i * 8 + 4);
    buf.writeUInt32LE(funcs[i].eo, ft + fo);
    buf.writeInt32LE(cursor, ft + fo + 4);
    cursor += nameBuf.length;
  }
  buf.writeUInt32LE(0x980, ft + funcs.length * 8);

  return { buf, canaryOff, regStart, inelBranchOff, goTextOff };
}

test('PE header parsing locates .text and maps Go textStart VA to file offset', () => {
  const { buf, goTextOff } = buildSyntheticWindowsCliX64();
  const parsed = pe.parsePe(buf);
  assert.equal(parsed.format, 'PE64');
  assert.equal(parsed.arch, 'x64');
  assert.equal(parsed.imageBase, IMAGE_BASE);
  assert.equal(parsed.text.name, '.text');
  assert.equal(parsed.text.rawPtr, TEXT_RAWP);
  // .text 内的目标 VA 必须换算回文件偏移，而不是节内相对偏移
  assert.equal(pe.peVaToFileOffset(parsed, IMAGE_BASE + TEXT_RVA + 0x80), goTextOff);
  assert.throws(() => pe.peVaToFileOffset(parsed, 0x7fffffff), /不属于任何 PE 节/);
});

test('analyzePeRegionUnlock detects the unpatched free-tier branch', () => {
  const { buf, inelBranchOff } = buildSyntheticWindowsCliX64();
  const analysis = pe.analyzePeRegionUnlock(buf);
  assert.equal(analysis.ok, true, analysis.error);
  assert.equal(analysis.status, 'unpatched');
  assert.equal(analysis.format, 'PE64');
  assert.equal(analysis.arch, 'x64');
  assert.equal(analysis.goTextSource, 'pe-imagebase');
  assert.equal(analysis.branchOffset, inelBranchOff);
  assert.equal(analysis.currentBytes.length, analysis.patchedBytes.length);
});

test('Go Windows builds that store textStart=0 fall back to the .text section start', () => {
  const { buf, inelBranchOff } = buildSyntheticWindowsCliX64({ textStartAtSectionStart: true });
  const analysis = pe.analyzePeRegionUnlock(buf);
  assert.equal(analysis.ok, true, analysis.error);
  assert.equal(analysis.status, 'unpatched');
  assert.equal(analysis.goTextSource, 'pe-text-fallback');
  assert.equal(analysis.branchOffset, inelBranchOff);

  const patched = pe.patchPeBuffer(buf);
  assert.equal(patched.modified, true);
  assert.equal(patched.region.status, 'patched');
});

test('patchPeBuffer unlocks idempotently and leaves canary bytes untouched', () => {
  const { buf, canaryOff, inelBranchOff } = buildSyntheticWindowsCliX64();
  const canaryBefore = Buffer.from(buf.subarray(canaryOff, canaryOff + 10));

  const first = pe.patchPeBuffer(buf);
  assert.equal(first.ok, true, first.region && first.region.error);
  assert.equal(first.modified, true);
  assert.equal(first.region.status, 'patched');
  assert.notDeepEqual(first.buffer.subarray(inelBranchOff, inelBranchOff + 6), buf.subarray(inelBranchOff, inelBranchOff + 6));
  assert.deepEqual(first.buffer.subarray(canaryOff, canaryOff + 10), canaryBefore);

  // 二次补丁必须识别为已解锁且不再改字节
  const second = pe.patchPeBuffer(first.buffer);
  assert.equal(second.ok, true);
  assert.equal(second.modified, false);
  assert.equal(second.region.status, 'patched');
  assert.deepEqual(second.buffer, first.buffer);
});

test('patchPeBuffer refuses to patch when the branch site already changed', () => {
  const { buf, inelBranchOff } = buildSyntheticWindowsCliX64();
  const tampered = Buffer.from(buf);
  tampered[inelBranchOff] = 0xe9; // 与分析的 currentBytes 不一致

  const res = pe.patchPeBuffer(tampered);
  assert.equal(res.ok, false);
  assert.equal(res.modified, false);
  assert.equal(res.region.ok, false);
  // 站点被改动后既可能识别为「模式不匹配」，也可能识别为「补丁点已变」，但都必须拒绝改写
  assert.match(String(res.region.code || ''), /^(REGION_SITE_CHANGED|PATTERN_NOT_FOUND|PATTERN_MISSING)$/);
  assert.deepEqual(res.buffer, tampered);
});

test('patchPeBinaryFile rewrites the PE in place and re-analysis reports patched', () => {
  const { buf } = buildSyntheticWindowsCliX64();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-pe-'));
  const target = path.join(dir, 'agy.exe');
  fs.writeFileSync(target, buf);
  try {
    const res = pe.patchPeBinaryFile(target);
    assert.equal(res.ok, true, res.error || (res.region && res.region.error));
    assert.equal(res.modified, true);

    const patched = fs.readFileSync(target);
    const analysis = pe.analyzePeRegionUnlock(patched);
    assert.equal(analysis.status, 'patched');

    const again = pe.patchPeBinaryFile(target);
    assert.equal(again.ok, true);
    assert.equal(again.modified, false);
    assert.deepEqual(fs.readFileSync(target), patched);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('analyzeAgyCli / applyAgyCliUnlock route Windows PE binaries through the PE patcher', () => {
  const { buf } = buildSyntheticWindowsCliX64();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-pe-cli-'));
  const target = path.join(dir, 'agy.exe');
  fs.writeFileSync(target, buf);
  try {
    const analysis = cliUnlock.analyzeAgyCli({ binaryPath: target });
    assert.equal(analysis.found, true);
    assert.equal(analysis.format, 'PE64');
    assert.equal(analysis.arch, 'x64');
    assert.equal(analysis.status, 'unpatched');

    const applied = cliUnlock.applyAgyCliUnlock({ binaryPath: target, skipBackup: true, skipCodesign: true });
    assert.equal(applied.ok, true, applied.error);
    assert.equal(applied.changed, true);
    assert.match(applied.message, /PE64 x64/);

    const recheck = cliUnlock.applyAgyCliUnlock({ binaryPath: target, skipBackup: true, skipCodesign: true });
    assert.equal(recheck.ok, true, recheck.error);
    assert.equal(recheck.changed, false);
    assert.equal(recheck.alreadyPatched, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Windows CLI discovery includes the official %LOCALAPPDATA%\\agy\\bin install path', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hakimi-win-cli-'));
  const prevLocal = process.env.LOCALAPPDATA;
  try {
    process.env.LOCALAPPDATA = tmp;
    const detected = cliUnlock.detectAgyCliBinary({ homeDir: path.join(tmp, 'home') });
    const expected = path.join(tmp, 'agy', 'bin', 'agy.exe');
    assert.ok(
      detected.candidatePaths.some((p) => p.toLowerCase() === expected.toLowerCase()),
      `candidate list should contain ${expected}`
    );
  } finally {
    if (prevLocal === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = prevLocal;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('PE32 x86 and malformed images are reported unsupported instead of patched', () => {
  // PE32 (0x10b) + i386（0x14c）：架构不支持
  const buf = buildSyntheticWindowsCliX64().buf;
  buf.writeUInt16LE(0x10b, 0x98);
  buf.writeUInt16LE(0x014c, 0x84);
  const legacy = pe.analyzePeRegionUnlock(buf);
  assert.equal(legacy.ok, false);
  assert.equal(legacy.code, 'UNSUPPORTED_PE_ARCH');

  // 非 PE 数据
  const garbage = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(200, 0x41)]);
  assert.equal(pe.isPeBuffer(garbage), false);
  const invalid = pe.analyzePeRegionUnlock(garbage);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'INVALID_PE');
  assert.throws(() => pe.parsePe(garbage), /非有效 PE/);

  // PE 但缺少 Go 符号表
  const noPcln = buildSyntheticWindowsCliX64().buf;
  noPcln.fill(0, RDATA_RAWP, RDATA_RAWP + 0x200);
  const missing = pe.analyzePeRegionUnlock(noPcln);
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'PCLNTAB_NOT_FOUND');
});
