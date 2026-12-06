'use strict';

/**
 * Windows PE32/PE32+（Go amd64 / arm64）地区解锁支持。
 *
 * 与 Linux ELF64 的差异仅在容器：Windows 上的 `agy.exe` / `language_server.exe`
 * 同为 Go 编译的 amd64 机器码，因此指令级模式分析完全复用 `analyzeX64RegionInRange`
 * 与 `analyzeArm64RegionInRange`，本模块只负责：
 *   1. 解析 PE 头与节表，得到 `.text` 的文件偏移；
 *   2. 把 Go `.gopclntab` 里的 `textStart`（VA）换算成文件偏移；
 *   3. 用 `scanGopclntabBySuffix` 定位 `authclient.*` 符号并给出函数体范围；
 *   4. 以文件偏移语义产出 `branchOffset / currentBytes / patchedBytes`，
 *      与 ELF 分支保持同构，便于 `meter-cli-unlock.js` 共用补丁与校验流程。
 */

const fs = require('fs');
const path = require('path');

const {
  REGION_FUNC_CANDIDATES,
  sha256Buffer,
  scanGopclntabBySuffix,
  analyzeArm64RegionInRange,
  selectRegionUnlockCandidate,
} = require('./binary-utils');

const { analyzeX64RegionInRange } = require('./meter-ssh');

const DOS_MAGIC = 0x5a4d;
const PE_SIGNATURE = 0x00004550;
const MACHINE_X64 = 0x8664;
const MACHINE_ARM64 = 0xaa64;
const OPTIONAL_MAGIC_PE32 = 0x10b;
const OPTIONAL_MAGIC_PE32PLUS = 0x20b;
const IMAGE_SCN_MEM_EXECUTE = 0x20000000;

function isPeBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x40) return false;
  if (buf.readUInt16LE(0) !== DOS_MAGIC) return false;
  const peOff = buf.readUInt32LE(0x3c);
  if (!Number.isInteger(peOff) || peOff <= 0 || peOff + 24 > buf.length) return false;
  return buf.readUInt32LE(peOff) === PE_SIGNATURE;
}

function readSection(buf, offset) {
  const name = buf
    .toString('ascii', offset, offset + 8)
    .replace(/\0+$/, '')
    .trim();
  return {
    name,
    vsize: buf.readUInt32LE(offset + 8),
    va: buf.readUInt32LE(offset + 12),
    rawSize: buf.readUInt32LE(offset + 16),
    rawPtr: buf.readUInt32LE(offset + 20),
    characteristics: buf.readUInt32LE(offset + 36),
  };
}

/**
 * 解析 PE32 / PE32+ 头与节表。
 * @param {Buffer} buf
 */
function parsePe(buf) {
  if (!isPeBuffer(buf)) {
    throw new Error('非有效 PE 可执行文件（缺少 MZ / PE\\0\\0 签名）');
  }
  const peOff = buf.readUInt32LE(0x3c);
  const machine = buf.readUInt16LE(peOff + 4);
  const numberOfSections = buf.readUInt16LE(peOff + 6);
  const optionalHeaderSize = buf.readUInt16LE(peOff + 20);
  const optionalHeaderOffset = peOff + 24;
  if (optionalHeaderOffset + optionalHeaderSize > buf.length || optionalHeaderSize < 64) {
    throw new Error('PE 可选头越界或长度异常');
  }
  const magic = buf.readUInt16LE(optionalHeaderOffset);
  if (magic !== OPTIONAL_MAGIC_PE32 && magic !== OPTIONAL_MAGIC_PE32PLUS) {
    throw new Error(`不支持的 PE 可选头 Magic: 0x${magic.toString(16)}`);
  }
  const isPlus = magic === OPTIONAL_MAGIC_PE32PLUS;
  const imageBase = isPlus
    ? Number(buf.readBigUInt64LE(optionalHeaderOffset + 24))
    : buf.readUInt32LE(optionalHeaderOffset + 28);

  let arch = 'unknown';
  if (machine === MACHINE_X64) arch = 'x64';
  else if (machine === MACHINE_ARM64) arch = 'arm64';
  else if (machine === 0x014c) arch = 'x86';

  const sectionTableOffset = optionalHeaderOffset + optionalHeaderSize;
  const sections = [];
  for (let i = 0; i < numberOfSections; i++) {
    const offset = sectionTableOffset + i * 40;
    if (offset + 40 > buf.length) throw new Error('PE 节表越界');
    sections.push(readSection(buf, offset));
  }
  if (sections.length === 0) throw new Error('PE 文件未包含任何节');

  const text =
    sections.find((s) => (s.characteristics & IMAGE_SCN_MEM_EXECUTE) !== 0) ||
    sections.find((s) => s.name === '.text') ||
    null;
  if (!text || text.rawSize <= 0) throw new Error('PE 文件缺少可执行 .text 节');

  return {
    format: isPlus ? 'PE64' : 'PE32',
    arch,
    machine,
    imageBase,
    sections,
    text,
    checksumOffset: optionalHeaderOffset + 64,
  };
}

/**
 * 把绝对虚拟地址（含 ImageBase）换算为文件偏移。
 * @param {ReturnType<typeof parsePe>} pe
 * @param {number} va
 */
function peVaToFileOffset(pe, va) {
  if (!Number.isFinite(va) || va <= 0) throw new Error(`非法虚拟地址: ${va}`);
  const rva = va - pe.imageBase;
  for (const section of pe.sections) {
    const span = Math.max(section.vsize, section.rawSize);
    if (rva >= section.va && rva < section.va + span) {
      const delta = rva - section.va;
      if (delta >= section.rawSize) {
        throw new Error(`虚拟地址 0x${va.toString(16)} 落在未映射的节尾（${section.name}）`);
      }
      return section.rawPtr + delta;
    }
  }
  throw new Error(`虚拟地址 0x${va.toString(16)} 不属于任何 PE 节`);
}

/**
 * 在 PE 中定位 Go 符号表并解析目标函数。
 * @param {Buffer} buf
 * @param {ReturnType<typeof parsePe>} pe
 * @param {string[]} targetSuffixes
 */
function findPeGoFunctions(buf, pe, targetSuffixes) {
  const resolveBase = (_pclnOff, textStart) => {
    let goTextOff = null;
    try {
      goTextOff = peVaToFileOffset(pe, textStart);
    } catch {
      goTextOff = null;
    }
    if (!Number.isInteger(goTextOff) || goTextOff < 0) {
      // Go 1.21+ 的 Windows 构建偶有 textStart 与节首不一致的裁剪版本，
      // 回退到 .text 节首并交由函数体边界校验兜底。
      goTextOff = pe.text.rawPtr;
      return { goTextOff, goTextVA: pe.imageBase + pe.text.va, source: 'pe-text-fallback' };
    }
    return { goTextOff, goTextVA: textStart, source: 'pe-imagebase' };
  };

  // Go pclntab 头的第 7 字节是 minLC：amd64 为 0x01，arm64 为 0x04。
  const minLCs = pe.arch === 'arm64' ? [0x04, 0x01] : [0x01, 0x04];
  let last = { foundPcln: false, funcs: Object.create(null) };
  for (const minLC of minLCs) {
    last = scanGopclntabBySuffix(buf, targetSuffixes, { minLC, resolveBase });
    if (last.foundPcln) return last;
  }
  return last;
}

/**
 * 只读分析：判断 PE 中的 free-tier 地区分支状态（不改写缓冲区）。
 * @param {Buffer|string} filePathOrBuf
 */
function analyzePeRegionUnlock(filePathOrBuf) {
  const buf = Buffer.isBuffer(filePathOrBuf) ? filePathOrBuf : fs.readFileSync(String(filePathOrBuf));
  const sha256 = sha256Buffer(buf);
  let pe;
  try {
    pe = parsePe(buf);
  } catch (e) {
    return { ok: false, status: 'unsupported', code: 'INVALID_PE', sha256, error: e.message };
  }
  if (pe.arch !== 'x64' && pe.arch !== 'arm64') {
    return {
      ok: false,
      status: 'unsupported',
      code: 'UNSUPPORTED_PE_ARCH',
      sha256,
      format: pe.format,
      arch: pe.arch,
      error: `仅支持 PE amd64 / arm64，当前为 ${pe.arch}`,
    };
  }
  const goInfo = findPeGoFunctions(buf, pe, REGION_FUNC_CANDIDATES);
  if (!goInfo.foundPcln) {
    return {
      ok: false,
      status: 'pclntab_missing',
      code: 'PCLNTAB_NOT_FOUND',
      sha256,
      format: pe.format,
      arch: pe.arch,
      error: '找不到 Go .gopclntab 符号表',
    };
  }
  const candidateFns = REGION_FUNC_CANDIDATES
    .filter((suffix) => Boolean(goInfo.funcs[suffix]))
    .map((suffix) => ({ suffix, fn: goInfo.funcs[suffix] }));
  if (candidateFns.length === 0) {
    return {
      ok: false,
      status: 'symbol_missing',
      code: 'SYMBOL_NOT_FOUND',
      sha256,
      format: pe.format,
      arch: pe.arch,
      error: `找不到 ${REGION_FUNC_CANDIDATES.join(' / ')}`,
    };
  }

  const textStart = pe.text.rawPtr;
  const textEnd = Math.min(buf.length, pe.text.rawPtr + pe.text.rawSize);
  const candidateResults = candidateFns.map(({ suffix, fn }) => {
    const fnStart = Math.max(textStart, fn.fnStart);
    const fnEnd = Math.min(textEnd, fn.fnEnd);
    if (fnEnd <= fnStart + 24) {
      return {
        suffix,
        result: { ok: false, status: 'pattern_missing', code: 'FUNCTION_TOO_SMALL', fnName: fn.name, error: '函数体过短' },
      };
    }
    const res =
      pe.arch === 'arm64'
        ? analyzeArm64RegionInRange(buf, fnStart, fnEnd, fn.name)
        : analyzeX64RegionInRange(buf, fnStart, fnEnd, fn.name);
    return { suffix, result: res };
  });

  const res = selectRegionUnlockCandidate(candidateResults);
  return { ...res, format: pe.format, arch: pe.arch, goTextSource: goInfo.goTextSource, sha256 };
}

/**
 * 在内存中应用地区补丁（不落盘）。
 * @param {Buffer} inputBuf
 */
function patchPeBuffer(inputBuf) {
  const buf = Buffer.from(inputBuf);
  const reg = analyzePeRegionUnlock(buf);
  let regionResult = reg;
  let modified = false;

  if (reg.ok && reg.status === 'unpatched') {
    const { branchOffset, currentBytes, patchedBytes } = reg;
    if (
      !Number.isInteger(branchOffset) ||
      branchOffset < 0 ||
      !Buffer.isBuffer(currentBytes) ||
      !Buffer.isBuffer(patchedBytes) ||
      currentBytes.length !== patchedBytes.length ||
      branchOffset + patchedBytes.length > buf.length ||
      !buf.subarray(branchOffset, branchOffset + currentBytes.length).equals(currentBytes)
    ) {
      return {
        ok: false,
        modified: false,
        buffer: buf,
        region: { ...reg, ok: false, status: 'site_changed', code: 'REGION_SITE_CHANGED', error: '地区分支与分析结果不一致' },
      };
    }
    patchedBytes.copy(buf, branchOffset);
    regionResult = { ...reg, status: 'patched', changed: true };
    modified = true;
  } else if (reg.ok) {
    regionResult = { ...reg, changed: false };
  }

  return { ok: Boolean(regionResult && regionResult.ok), modified, buffer: buf, region: regionResult };
}

/**
 * 直接对 PE 文件应用地区补丁（原子替换）。
 * @param {string} filePath
 */
function patchPeBinaryFile(filePath) {
  const target = path.resolve(String(filePath || ''));
  if (!target || !fs.existsSync(target)) {
    return { ok: false, error: `找不到目标 PE 文件: ${filePath}` };
  }
  const input = fs.readFileSync(target);
  const res = patchPeBuffer(input);
  if (res.modified) {
    const tmpPath = `${target}.hakimi_tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, res.buffer);
    fs.renameSync(tmpPath, target);
  }
  return { ok: res.ok, modified: res.modified, region: res.region };
}

module.exports = {
  isPeBuffer,
  parsePe,
  peVaToFileOffset,
  findPeGoFunctions,
  analyzePeRegionUnlock,
  patchPeBuffer,
  patchPeBinaryFile,
};
