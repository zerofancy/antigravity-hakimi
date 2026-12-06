'use strict';
/**
 * Remote SSH Integration Engine for 哈基米.app
 * - Adaptive Linux ELF64 (x86-64 & arm64) Region Unlock (ValidateAndOnboardAccount)
 * - Bootstrap script decorator for dist/remote/bootstrapScript.js (auto-patches remote language_server)
 * - In-memory SSH remote session registry & Electron session-routed Connect RPC transport
 *
 * Strictly read-only toward official Antigravity.app; zero System Prompt modifications.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {
  REGION_FUNC_CANDIDATES,
  sha256Buffer,
  readCString,
  scanGopclntabBySuffix,
  analyzeArm64RegionInRange,
  selectRegionUnlockCandidate,
} = require('./binary-utils');

const TARGET_REGION_FUNC = 'authclient.ValidateAndOnboardAccount';
const TARGET_REGION_FUNCS = REGION_FUNC_CANDIDATES;
const FREE_TIE_BYTES = Buffer.from('667265652d746965', 'hex'); // "free-tie" LE

// ============================================================================
// 1. Pure Node.js Linux ELF64 (x86-64 & arm64) Adaptive Region Analyzer & Patcher
// ============================================================================

function parseElf64(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) {
    throw new Error('目标文件过小，非有效 ELF64 可执行文件');
  }
  if (buf[0] !== 0x7f || buf[1] !== 0x45 || buf[2] !== 0x4c || buf[3] !== 0x46) {
    throw new Error('非 ELF 二进制文件');
  }
  if (buf[4] !== 2 || buf[5] !== 1) {
    throw new Error(`仅支持 64-bit 小端 ELF (class=${buf[4]}, data=${buf[5]})`);
  }
  const eMachine = buf.readUInt16LE(18);
  const arch = eMachine === 62 ? 'x86-64' : eMachine === 183 ? 'arm64' : null;
  if (!arch) {
    throw new Error(`不支持的 ELF 架构 e_machine=${eMachine}`);
  }
  const eShoff = Number(buf.readBigUInt64LE(40));
  const eShentsize = buf.readUInt16LE(58);
  const eShnum = buf.readUInt16LE(60);
  const eShstrndx = buf.readUInt16LE(62);
  if (!eShoff || eShentsize < 64 || eShnum === 0 || eShstrndx >= eShnum) {
    throw new Error('ELF 缺少有效的 Section Header 表');
  }
  const shstrEntryOff = eShoff + eShstrndx * eShentsize;
  if (shstrEntryOff + 64 > buf.length) {
    throw new Error('ELF shstrtab 表项越界');
  }
  const shstrOff = Number(buf.readBigUInt64LE(shstrEntryOff + 24));
  const sections = [];
  const byName = Object.create(null);

  for (let i = 0; i < eShnum; i++) {
    const off = eShoff + i * eShentsize;
    if (off + 64 > buf.length) break;
    const shName = buf.readUInt32LE(off);
    const shType = buf.readUInt32LE(off + 4);
    const shAddr = Number(buf.readBigUInt64LE(off + 16));
    const shOffset = Number(buf.readBigUInt64LE(off + 24));
    const shSize = Number(buf.readBigUInt64LE(off + 32));
    const name = readCString(buf, shstrOff + shName, 256);
    const sec = { name, type: shType, addr: shAddr, offset: shOffset, size: shSize };
    sections.push(sec);
    if (name && !byName[name]) byName[name] = sec;
  }

  const textSec = byName['.text'];
  if (!textSec || textSec.size <= 0) {
    throw new Error('ELF 中未找到 .text 段');
  }

  return {
    format: 'ELF64',
    arch,
    textVA: textSec.addr,
    textOff: textSec.offset,
    textSize: textSec.size,
    relaDyn: byName['.rela.dyn'] || null,
    sections,
    byName,
  };
}

function fileOffToVA(elf, fileOff) {
  for (const sec of elf.sections) {
    if (sec.size > 0 && sec.addr > 0 && fileOff >= sec.offset && fileOff < sec.offset + sec.size) {
      return sec.addr + (fileOff - sec.offset);
    }
  }
  return fileOff;
}

function resolveElfGoTextBase(buf, elf, pclnOff, textStartFromHeader) {
  const { textVA, textOff, textSize } = elf;
  if (
    Number.isFinite(textStartFromHeader) &&
    textStartFromHeader >= textVA &&
    textStartFromHeader < textVA + textSize
  ) {
    return {
      goTextVA: textStartFromHeader,
      goTextOff: textOff + (textStartFromHeader - textVA),
      source: 'pclntab_header',
    };
  }

  // PIE Go ELF binaries leave pcHeader.textStart == 0 and store runtime.text via .rela.dyn in firstmoduledata
  if (elf.relaDyn && elf.relaDyn.size >= 24) {
    const pclnVA = fileOffToVA(elf, pclnOff);
    const needle = Buffer.alloc(8);
    needle.writeBigUInt64LE(BigInt(pclnVA), 0);
    const rOff = elf.relaDyn.offset;
    const rEnd = Math.min(buf.length, rOff + elf.relaDyn.size);

    let pos = rOff;
    while (pos < rEnd) {
      const hit = buf.indexOf(needle, pos);
      if (hit < 0 || hit >= rEnd) break;
      pos = hit + 8;
      if ((hit - rOff) % 24 !== 16) continue;
      const moddataVA = Number(buf.readBigUInt64LE(hit - 16));
      const candidates = new Map();
      const scanRange = (start, end) => {
        for (let p = start; p + 24 <= end; p += 24) {
          const ro = Number(buf.readBigUInt64LE(p));
          if (ro >= moddataVA && ro < moddataVA + 0x160) {
            const ra = Number(buf.readBigInt64LE(p + 16));
            if (ra >= textVA && ra < textVA + textSize) {
              candidates.set(ra, (candidates.get(ra) || 0) + 1);
            }
          }
        }
      };
      const winStart = Math.max(rOff, hit - 16 - 24 * 64);
      const winEnd = Math.min(rEnd, hit - 16 + 24 * 128);
      scanRange(winStart, winEnd);
      if (candidates.size === 0) {
        scanRange(rOff, rEnd);
      }
      if (candidates.size > 0) {
        let bestVA = null;
        let bestCount = -1;
        for (const [va, cnt] of candidates.entries()) {
          if (cnt > bestCount || (cnt === bestCount && va < bestVA)) {
            bestVA = va;
            bestCount = cnt;
          }
        }
        return {
          goTextVA: bestVA,
          goTextOff: textOff + (bestVA - textVA),
          source: 'rela_firstmoduledata',
        };
      }
    }
  }

  return {
    goTextVA: textVA,
    goTextOff: textOff,
    source: 'text_section_start',
  };
}

function findElfGoFunctions(buf, elf, targetSuffixes, options = {}) {
  const minLC = elf.arch === 'arm64' ? 0x04 : 0x01;
  return scanGopclntabBySuffix(buf, targetSuffixes, {
    minLC,
    maxNfunc: options.maxNfunc ?? 5000000,
    resolveBase: (pclnOff, textStart) => resolveElfGoTextBase(buf, elf, pclnOff, textStart),
  });
}

function decodeX64JneOrJmp(buf, off, fnEnd) {
  if (off + 2 > fnEnd) return null;
  const b0 = buf[off];
  const b1 = buf[off + 1];
  if (b0 === 0x0f && b1 === 0x85 && off + 6 <= fnEnd) {
    const rel32 = buf.readInt32LE(off + 2);
    const patched = Buffer.alloc(6);
    patched[0] = 0x90;
    patched[1] = 0xe9;
    patched.writeInt32LE(rel32, 2);
    return { len: 6, state: 'unpatched', target: off + 6 + rel32, patched };
  }
  if (b0 === 0x90 && b1 === 0xe9 && off + 6 <= fnEnd) {
    const rel32 = buf.readInt32LE(off + 2);
    return { len: 6, state: 'patched', target: off + 6 + rel32, patched: Buffer.from(buf.subarray(off, off + 6)) };
  }
  if (b0 === 0xe9 && off + 6 <= fnEnd && buf[off + 5] === 0x90) {
    const rel32 = buf.readInt32LE(off + 1);
    return { len: 6, state: 'patched', target: off + 5 + rel32, patched: Buffer.from(buf.subarray(off, off + 6)) };
  }
  if (b0 === 0x75) {
    const rel8 = buf.readInt8(off + 1);
    const patched = Buffer.from([0xeb, buf[off + 1]]);
    return { len: 2, state: 'unpatched', target: off + 2 + rel8, patched };
  }
  if (b0 === 0xeb) {
    const rel8 = buf.readInt8(off + 1);
    return { len: 2, state: 'patched', target: off + 2 + rel8, patched: Buffer.from(buf.subarray(off, off + 2)) };
  }
  return null;
}

function isX64EarlyReturnNil(buf, pos, fnEnd) {
  if (!Number.isInteger(pos) || pos < 0 || pos >= fnEnd) return false;
  const limit = Math.min(fnEnd, pos + 0x18);
  let hasZeroEax = false;
  for (let i = pos; i < limit; i++) {
    if (buf[i] === 0xe8) return false; // call rel32
    if (
      (i + 1 < limit && (buf[i] === 0x31 || buf[i] === 0x33) && buf[i + 1] === 0xc0) ||
      (i + 4 < limit &&
        buf[i] === 0xb8 &&
        buf[i + 1] === 0x00 &&
        buf[i + 2] === 0x00 &&
        buf[i + 3] === 0x00 &&
        buf[i + 4] === 0x00)
    ) {
      hasZeroEax = true;
    }
    if (buf[i] === 0xc3) {
      return hasZeroEax;
    }
  }
  return false;
}

function analyzeX64RegionInRange(buf, fnStart, fnEnd, fnName) {
  const hasFreeTieConst = buf.indexOf(FREE_TIE_BYTES, fnStart) >= fnStart && buf.indexOf(FREE_TIE_BYTES, fnStart) < fnEnd;
  const candidates = [];
  const seenJOff = new Set();

  for (let p = fnStart; p < fnEnd - 24; p++) {
    let cmpLen = 0;
    if ((buf[p] === 0x48 || buf[p] === 0x49) && buf[p + 1] === 0x83 && (buf[p + 2] & 0xf8) === 0xf8 && buf[p + 3] === 0x09) {
      cmpLen = 4;
    } else if (
      buf[p] === 0x83 &&
      (buf[p + 1] & 0xf8) === 0xf8 &&
      buf[p + 2] === 0x09 &&
      !(p > fnStart && (buf[p - 1] === 0x48 || buf[p - 1] === 0x49))
    ) {
      cmpLen = 3;
    } else {
      continue;
    }

    const jOff = p + cmpLen;
    if (seenJOff.has(jOff)) continue;
    const br = decodeX64JneOrJmp(buf, jOff, fnEnd);
    if (!br) continue;

    const afterBr = jOff + br.len;
    const freeIdx = buf.indexOf(FREE_TIE_BYTES, afterBr);
    if (freeIdx < 0 || freeIdx > afterBr + 16) continue;

    let tailEnd = null;
    let loopTop = null;
    const tailScanEnd = Math.min(fnEnd - 6, freeIdx + 0x30);
    for (let q = freeIdx + 8; q < tailScanEnd; q++) {
      let nextQ = -1;
      if (buf[q] === 0x80 && (buf[q + 1] & 0xf8) === 0x78 && buf[q + 2] === 0x08 && buf[q + 3] === 0x72) {
        nextQ = q + 4;
      } else if (buf[q] === 0x80 && buf[q + 1] === 0x7c && buf[q + 3] === 0x08 && buf[q + 4] === 0x72) {
        nextQ = q + 5;
      }
      if (nextQ < 0 || nextQ + 2 > fnEnd) continue;
      let tTarget = null;
      let tEnd = null;
      if (buf[nextQ] === 0x0f && buf[nextQ + 1] === 0x85 && nextQ + 6 <= fnEnd) {
        tTarget = nextQ + 6 + buf.readInt32LE(nextQ + 2);
        tEnd = nextQ + 6;
      } else if (buf[nextQ] === 0x75) {
        tTarget = nextQ + 2 + buf.readInt8(nextQ + 1);
        tEnd = nextQ + 2;
      }
      if (tTarget !== null && tTarget >= fnStart && tTarget < p) {
        loopTop = tTarget;
        tailEnd = tEnd;
        break;
      }
    }
    if (tailEnd === null || loopTop === null) continue;

    const loopExits = [];
    const loopScanEnd = Math.min(p, loopTop + 0x48);
    for (let r = loopTop; r < loopScanEnd - 2; r++) {
      let dest = null;
      if (buf[r] === 0x0f && buf[r + 1] >= 0x80 && buf[r + 1] <= 0x8f && r + 6 <= fnEnd) {
        dest = r + 6 + buf.readInt32LE(r + 2);
      } else if (buf[r] >= 0x70 && buf[r] <= 0x7f) {
        dest = r + 2 + buf.readInt8(r + 1);
      }
      if (dest !== null && dest >= tailEnd && dest < fnEnd) {
        loopExits.push({ offset: r, dest });
      }
    }
    if (loopExits.length === 0) continue;

    let immediateBreakTarget = null;
    if (tailEnd + 2 <= fnEnd && buf[tailEnd] === 0xeb) {
      immediateBreakTarget = tailEnd + 2 + buf.readInt8(tailEnd + 1);
    } else if (tailEnd + 5 <= fnEnd && buf[tailEnd] === 0xe9) {
      immediateBreakTarget = tailEnd + 5 + buf.readInt32LE(tailEnd + 1);
    }

    const isBreakOnly =
      immediateBreakTarget !== null && loopExits.some((e) => e.dest === immediateBreakTarget);
    const isEarlyReturn =
      !isBreakOnly &&
      isX64EarlyReturnNil(buf, immediateBreakTarget !== null ? immediateBreakTarget : tailEnd, fnEnd);
    const isAllowedExit = isBreakOnly || isEarlyReturn;
    const hasMatchBody =
      !isAllowedExit &&
      br.target === loopTop &&
      loopExits.some((e) => e.dest > tailEnd + 0x10);

    seenJOff.add(jOff);
    candidates.push({
      p,
      jOff,
      jLen: br.len,
      state: br.state,
      target: br.target,
      patched: br.patched,
      loopTop,
      tailEnd,
      hasMatchBody,
      isBreakOnly,
      isEarlyReturn,
      isAllowedExit,
    });
  }

  const ineligible = candidates.filter((c) => c.hasMatchBody);
  const allowed = candidates.filter((c) => c.isAllowedExit && !c.hasMatchBody);

  if (ineligible.length === 0) {
    return { ok: false, status: 'pattern_missing', code: 'PATTERN_NOT_FOUND', fnName, hasFreeTieConst, allowedTiersCount: allowed.length, error: '未找到 x86-64 free-tier 地区限制分支' };
  }
  if (ineligible.length > 1) {
    return { ok: false, status: 'ambiguous', code: 'AMBIGUOUS_MATCH', fnName, error: `在 ${fnName || 'ValidateAndOnboardAccount'} 中命中 ${ineligible.length} 处 x86-64 候选分支` };
  }
  if (allowed.some((c) => c.state !== 'unpatched')) {
    return { ok: false, status: 'corrupted_allowed_tiers', code: 'ALLOWED_TIERS_MODIFIED', fnName, error: '检测到 allowedTiers 循环被意外修改' };
  }

  const hit = ineligible[0];
  return {
    ok: true,
    arch: 'x86-64',
    status: hit.state,
    fnName,
    fnStart,
    fnEnd,
    cmpOffset: hit.p,
    branchOffset: hit.jOff,
    branchLength: hit.jLen,
    targetOffset: hit.target,
    currentBytes: Buffer.from(buf.subarray(hit.jOff, hit.jOff + hit.jLen)),
    patchedBytes: hit.patched,
    allowedTiersCount: allowed.length,
    hasFreeTieConst,
  };
}

function analyzeElfRegionUnlock(filePathOrBuf) {
  const buf = Buffer.isBuffer(filePathOrBuf) ? filePathOrBuf : fs.readFileSync(String(filePathOrBuf));
  const sha256 = sha256Buffer(buf);
  let elf;
  try {
    elf = parseElf64(buf);
  } catch (e) {
    return { ok: false, status: 'unsupported', code: 'INVALID_ELF', sha256, error: e.message };
  }
  const goInfo = findElfGoFunctions(buf, elf, TARGET_REGION_FUNCS);
  if (!goInfo.foundPcln) {
    return { ok: false, status: 'pclntab_missing', code: 'PCLNTAB_NOT_FOUND', sha256, error: '找不到 Go .gopclntab 符号表' };
  }
  const candidateFns = TARGET_REGION_FUNCS
    .filter((suffix) => Boolean(goInfo.funcs[suffix]))
    .map((suffix) => ({ suffix, fn: goInfo.funcs[suffix] }));
  if (candidateFns.length === 0) {
    return { ok: false, status: 'symbol_missing', code: 'SYMBOL_NOT_FOUND', sha256, error: `找不到 ${TARGET_REGION_FUNCS.join(' / ')}` };
  }
  const candidateResults = candidateFns.map(({ suffix, fn }) => {
    const fnStart = Math.max(elf.textOff, fn.fnStart);
    const fnEnd = Math.min(buf.length, fn.fnEnd);
    if (fnEnd <= fnStart + 24) {
      return {
        suffix,
        result: { ok: false, status: 'pattern_missing', code: 'FUNCTION_TOO_SMALL', fnName: fn.name, error: '函数体过短' },
      };
    }
    const res =
      elf.arch === 'arm64'
        ? analyzeArm64RegionInRange(buf, fnStart, fnEnd, fn.name)
        : analyzeX64RegionInRange(buf, fnStart, fnEnd, fn.name);
    return { suffix, result: res };
  });
  const res = selectRegionUnlockCandidate(candidateResults);
  return { ...res, format: 'ELF64', goTextSource: goInfo.goTextSource, sha256 };
}

function patchElfBuffer(inputBuf) {
  const buf = Buffer.from(inputBuf);
  const reg = analyzeElfRegionUnlock(buf);
  let regionResult = reg;
  let modified = false;

  if (reg.ok && reg.status === 'unpatched') {
    reg.patchedBytes.copy(buf, reg.branchOffset);
    regionResult = { ...reg, status: 'patched', changed: true };
    modified = true;
  } else if (reg.ok) {
    regionResult = { ...reg, changed: false };
  }

  return {
    ok: Boolean(regionResult?.ok),
    modified,
    buffer: buf,
    region: regionResult,
  };
}

function patchElfBinaryFile(filePath) {
  const target = path.resolve(String(filePath || ''));
  if (!target || !fs.existsSync(target)) {
    return { ok: false, error: `找不到目标 ELF 文件: ${filePath}` };
  }
  const input = fs.readFileSync(target);
  const res = patchElfBuffer(input);
  if (res.modified) {
    const tmpPath = `${target}.hakimi_tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, res.buffer);
    fs.chmodSync(tmpPath, 0o755);
    fs.renameSync(tmpPath, target);
  }
  return {
    ok: res.ok,
    modified: res.modified,
    region: res.region,
  };
}

// ============================================================================
// 2. Embedded Self-Contained Python3 Remote ELF64 Region Patcher & Bootstrap Decorator
// ============================================================================

function getRemotePythonPatcherSource() {
  return `import json, os, struct, sys

FREE_TIE = bytes.fromhex("667265652d746965")

def sxt(v, bits):
    m = 1 << (bits - 1)
    return (v & (m - 1)) - (v & m)

def cstr(b, off, lim=2048):
    if off < 0 or off >= len(b):
        return ""
    e = b.find(b"\\x00", off, min(len(b), off + lim))
    if e < 0:
        e = min(len(b), off + lim)
    return b[off:e].decode("utf-8", "replace")

def parse_elf64(b):
    if len(b) < 64 or b[:4] != b"\\x7fELF" or b[4] != 2 or b[5] != 1:
        raise RuntimeError("not ELF64 LE")
    em = struct.unpack_from("<H", b, 18)[0]
    arch = "x86-64" if em == 62 else ("arm64" if em == 183 else None)
    if not arch:
        raise RuntimeError(f"unsupported arch {em}")
    shoff = struct.unpack_from("<Q", b, 40)[0]
    shentsize, shnum, shstrndx = struct.unpack_from("<HHH", b, 58)
    shstr_off = struct.unpack_from("<Q", b, shoff + shstrndx * shentsize + 24)[0]
    secs = []
    by_name = {}
    for idx in range(shnum):
        o = shoff + idx * shentsize
        if o + 64 > len(b):
            break
        sn, st, sf, sa, so, ss = struct.unpack_from("<IIQQQQ", b, o)
        nm = cstr(b, shstr_off + sn, 256)
        sec = (nm, sa, so, ss)
        secs.append(sec)
        if nm and nm not in by_name:
            by_name[nm] = sec
    if ".text" not in by_name:
        raise RuntimeError("missing .text")
    return arch, by_name[".text"], by_name.get(".rela.dyn"), secs

def find_go_funcs(b, arch, text_sec, rela_sec, secs, targets):
    _, tva, toff, tsz = text_sec
    minlc = 4 if arch == "arm64" else 1
    for mg in (bytes([0xf1, 0xff, 0xff, 0xff, 0, 0, minlc, 8]), bytes([0xf0, 0xff, 0xff, 0xff, 0, 0, minlc, 8])):
        pos = 0
        while True:
            i = b.find(mg, pos)
            if i < 0:
                break
            pos = i + 4
            if i + 72 > len(b):
                continue
            nfunc = struct.unpack_from("<Q", b, i + 8)[0]
            tstart = struct.unpack_from("<Q", b, i + 24)[0]
            fn_off = struct.unpack_from("<Q", b, i + 32)[0]
            pcln_off = struct.unpack_from("<Q", b, i + 64)[0]
            if not (1 <= nfunc < 5000000):
                continue
            ft = i + pcln_off
            fnm = i + fn_off
            if pcln_off <= 0 or fn_off <= 0 or ft + (nfunc + 1) * 8 > len(b) or fnm >= len(b):
                continue
            go_tva = tva
            if tva <= tstart < tva + tsz:
                go_tva = tstart
            elif rela_sec and rela_sec[3] >= 24:
                pcln_va = i
                for _, sa, so, ss in secs:
                    if ss > 0 and sa > 0 and so <= i < so + ss:
                        pcln_va = sa + (i - so)
                        break
                _, _, roff, rsz = rela_sec
                rend = min(len(b), roff + rsz)
                ndl = struct.pack("<Q", pcln_va)
                p = roff
                found_va = None
                while p < rend:
                    hit = b.find(ndl, p, rend)
                    if hit < 0:
                        break
                    p = hit + 8
                    if (hit - roff) % 24 != 16:
                        continue
                    mva = struct.unpack_from("<Q", b, hit - 16)[0]
                    cands = {}
                    def scan_r(s, e):
                        for q in range(s, e - 23, 24):
                            ro, _, ra = struct.unpack_from("<QQq", b, q)
                            if mva <= ro < mva + 0x160 and tva <= ra < tva + tsz:
                                cands[ra] = cands.get(ra, 0) + 1
                    scan_r(max(roff, hit - 16 - 24 * 64), min(rend, hit - 16 + 24 * 128))
                    if not cands:
                        scan_r(roff, rend)
                    if cands:
                        found_va = sorted(cands.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]
                        break
                if found_va is not None:
                    go_tva = found_va
            go_toff = toff + (go_tva - tva)
            found = {}
            for k in range(nfunc):
                eo, fo = struct.unpack_from("<II", b, ft + k * 8)
                frec = ft + fo
                if frec + 8 > len(b):
                    continue
                no = struct.unpack_from("<i", b, frec + 4)[0]
                if no < 0 or fnm + no >= len(b):
                    continue
                nm = cstr(b, fnm + no)
                for suf in targets:
                    if suf not in found and (nm == suf or nm.endswith("/" + suf) or nm.endswith("." + suf)):
                        neo = struct.unpack_from("<I", b, ft + (k + 1) * 8)[0]
                        found[suf] = (nm, eo, neo, go_toff + eo, go_toff + neo, go_tva + eo)
            return found
    return None

def is_x64_early_ret_nil(b, pos, fn_e):
    if pos is None or pos < 0 or pos >= fn_e:
        return False
    lim = min(fn_e, pos + 0x18)
    has_zero = False
    for i in range(pos, lim):
        if b[i] == 0xe8:
            return False
        if (i + 1 < lim and b[i] in (0x31, 0x33) and b[i+1] == 0xc0) or (
            i + 4 < lim and b[i] == 0xb8 and b[i+1] == 0 and b[i+2] == 0 and b[i+3] == 0 and b[i+4] == 0
        ):
            has_zero = True
        if b[i] == 0xc3:
            return has_zero
    return False

def analyze_region_x64(b, fn_s, fn_e):
    cands = []
    seen = set()
    for p in range(fn_s, fn_e - 24):
        if (b[p] in (0x48, 0x49)) and b[p+1] == 0x83 and (b[p+2] & 0xf8) == 0xf8 and b[p+3] == 0x09:
            clen = 4
        elif b[p] == 0x83 and (b[p+1] & 0xf8) == 0xf8 and b[p+2] == 0x09 and not (p > fn_s and b[p-1] in (0x48, 0x49)):
            clen = 3
        else:
            continue
        jo = p + clen
        if jo in seen or jo + 2 > fn_e:
            continue
        b0, b1 = b[jo], b[jo+1]
        if b0 == 0x0f and b1 == 0x85 and jo + 6 <= fn_e:
            r32 = struct.unpack_from("<i", b, jo + 2)[0]
            jlen, st, tgt, pbytes = 6, "unpatched", jo + 6 + r32, b"\\x90\\xe9" + b[jo+2:jo+6]
        elif b0 == 0x90 and b1 == 0xe9 and jo + 6 <= fn_e:
            r32 = struct.unpack_from("<i", b, jo + 2)[0]
            jlen, st, tgt, pbytes = 6, "patched", jo + 6 + r32, bytes(b[jo:jo+6])
        elif b0 == 0xe9 and jo + 6 <= fn_e and b[jo+5] == 0x90:
            r32 = struct.unpack_from("<i", b, jo + 1)[0]
            jlen, st, tgt, pbytes = 6, "patched", jo + 5 + r32, bytes(b[jo:jo+6])
        elif b0 == 0x75:
            r8 = struct.unpack_from("<b", b, jo + 1)[0]
            jlen, st, tgt, pbytes = 2, "unpatched", jo + 2 + r8, bytes([0xeb, b[jo+1]])
        elif b0 == 0xeb:
            r8 = struct.unpack_from("<b", b, jo + 1)[0]
            jlen, st, tgt, pbytes = 2, "patched", jo + 2 + r8, bytes(b[jo:jo+2])
        else:
            continue
        fi = b.find(FREE_TIE, jo + jlen, min(fn_e, jo + jlen + 24))
        if fi < 0:
            continue
        tail_end, ltop = None, None
        for q in range(fi + 8, min(fn_e - 6, fi + 0x30)):
            nq = -1
            if b[q] == 0x80 and (b[q+1] & 0xf8) == 0x78 and b[q+2] == 0x08 and b[q+3] == 0x72:
                nq = q + 4
            elif b[q] == 0x80 and b[q+1] == 0x7c and b[q+3] == 0x08 and b[q+4] == 0x72:
                nq = q + 5
            if nq < 0 or nq + 2 > fn_e:
                continue
            tt, te = None, None
            if b[nq] == 0x0f and b[nq+1] == 0x85 and nq + 6 <= fn_e:
                tt = nq + 6 + struct.unpack_from("<i", b, nq + 2)[0]
                te = nq + 6
            elif b[nq] == 0x75:
                tt = nq + 2 + struct.unpack_from("<b", b, nq + 1)[0]
                te = nq + 2
            if tt is not None and fn_s <= tt < p:
                ltop, tail_end = tt, te
                break
        if tail_end is None:
            continue
        exits = []
        for r in range(ltop, min(p, ltop + 0x48) - 2):
            d = None
            if b[r] == 0x0f and 0x80 <= b[r+1] <= 0x8f and r + 6 <= fn_e:
                d = r + 6 + struct.unpack_from("<i", b, r + 2)[0]
            elif 0x70 <= b[r] <= 0x7f:
                d = r + 2 + struct.unpack_from("<b", b, r + 1)[0]
            if d is not None and tail_end <= d < fn_e:
                exits.append(d)
        if not exits:
            continue
        imm_brk = None
        if tail_end + 2 <= fn_e and b[tail_end] == 0xeb:
            imm_brk = tail_end + 2 + struct.unpack_from("<b", b, tail_end + 1)[0]
        elif tail_end + 5 <= fn_e and b[tail_end] == 0xe9:
            imm_brk = tail_end + 5 + struct.unpack_from("<i", b, tail_end + 1)[0]
        is_brk = imm_brk is not None and imm_brk in exits
        is_ret = (not is_brk) and is_x64_early_ret_nil(b, imm_brk if imm_brk is not None else tail_end, fn_e)
        is_alw = is_brk or is_ret
        has_body = (not is_alw) and tgt == ltop and any(d > tail_end + 0x10 for d in exits)
        seen.add(jo)
        cands.append((jo, st, pbytes, has_body, is_alw))
    inel = [c for c in cands if c[3]]
    alw = [c for c in cands if c[4] and not c[3]]
    if len(inel) != 1 or any(c[1] != "unpatched" for c in alw):
        return None
    return inel[0][0], inel[0][1], inel[0][2]

def analyze_region_a64(b, fn_s, fn_e):
    def dec_bne(w, o):
        return o + sxt((w >> 5) & 0x7ffff, 19) * 4 if (w & 0xff00001f) == 0x54000001 else None
    def dec_cb(w, o):
        return o + sxt((w >> 5) & 0x7ffff, 19) * 4 if (w & 0xff000010) == 0x54000000 else None
    def dec_b(w, o):
        return o + sxt(w & 0x03ffffff, 26) * 4 if (w & 0xfc000000) == 0x14000000 else None
    def is_early_ret_nil(start_off):
        if start_off < 0 or start_off + 4 > fn_e:
            return False
        pos = start_off
        jt = dec_b(struct.unpack_from("<I", b, pos)[0], pos)
        if jt is not None and 0 <= jt and jt + 4 <= fn_e:
            pos = jt
        lim = min(fn_e, pos + 0x20)
        has_zero = False
        for off in range(pos, lim - 3, 4):
            w = struct.unpack_from("<I", b, off)[0]
            if (w & 0xfc000000) == 0x94000000 or (w & 0xfffffc1f) == 0xd63f0000:
                return False
            if w in (0xaa1f03e0, 0x2a1f03e0, 0xd2800000, 0x52800000):
                has_zero = True
            if w == 0xd65f03c0:
                return has_zero
        return False
    cands = []
    for p in range(fn_s, fn_e - 20, 4):
        w0, w1 = struct.unpack_from("<II", b, p)
        if (w0 & 0x7ffffc1f) != 0x7100241f:
            continue
        T = dec_bne(w1, p + 4)
        st = "unpatched" if T is not None else None
        if T is None:
            T = dec_b(w1, p + 4)
            if T is not None:
                st = "patched"
        if T is None or not (fn_s <= T < p):
            continue
        te, inter = None, 0
        for q in range(p + 8, min(fn_e - 8, p + 0x48) + 1, 4):
            wq0, wq1 = struct.unpack_from("<II", b, q)
            if (wq0 & 0x7ffffc1f) == 0x7101c81f and dec_bne(wq1, q + 4) == T:
                te = q + 8
                break
            if dec_bne(wq0, q) == T:
                inter += 1
        if te is None or inter < 1:
            continue
        exits = []
        for r in range(T, min(p, T + 0x30), 4):
            d = dec_cb(struct.unpack_from("<I", b, r)[0], r)
            if d is not None and d >= te:
                exits.append(d)
        if not exits:
            continue
        is_brk = all(d == te for d in exits)
        is_ret = (not is_brk) and is_early_ret_nil(te)
        is_alw = is_brk or is_ret
        has_body = (not is_alw) and any(d > te for d in exits)
        cands.append((p + 4, st, T, has_body, is_alw))
    inel = [c for c in cands if c[3]]
    alw = [c for c in cands if c[4] and not c[3]]
    if len(inel) != 1 or any(c[1] != "unpatched" for c in alw):
        return None
    bo, st, T = inel[0][0], inel[0][1], inel[0][2]
    off26 = (T - bo) // 4
    pbytes = struct.pack("<I", (0x14000000 | (off26 & 0x03ffffff)) & 0xffffffff)
    return bo, st, pbytes

def main():
    args = sys.argv[1:]
    analyze_only = "--analyze" in args
    pos = [a for a in args if a != "--analyze"]
    bin_path = pos[0]
    with open(bin_path, "rb") as f:
        data = bytearray(f.read())
    arch, tsec, rsec, secs = parse_elf64(data)
    targets = ["authclient.checkFreeTierEligibility", "authclient.ValidateAndOnboardAccount"]
    funcs = find_go_funcs(data, arch, tsec, rsec, secs, targets)
    if funcs is None:
        raise RuntimeError("gopclntab not found")
    present = [(t, funcs[t]) for t in targets if t in funcs]
    if not present:
        raise RuntimeError("ValidateAndOnboardAccount / checkFreeTierEligibility not found")
    hits = []
    for t, fn_reg in present:
        fn_s, fn_e = fn_reg[3], min(len(data), fn_reg[4])
        if fn_e <= fn_s + 24:
            continue
        h = analyze_region_a64(data, fn_s, fn_e) if arch == "arm64" else analyze_region_x64(data, fn_s, fn_e)
        if h:
            hits.append((t, h))
    if len(hits) != 1:
        raise RuntimeError("region free-tier branch not found" if not hits else "ambiguous free-tier branch match")
    _matched_fn, reg_hit = hits[0]
    reg_off, reg_st, reg_bytes = reg_hit
    changed = False
    if not analyze_only and reg_st == "unpatched":
        data[reg_off:reg_off+len(reg_bytes)] = reg_bytes
        changed = True
    if not analyze_only and changed:
        tmp_path = f"{bin_path}.hakimi_tmp.{os.getpid()}"
        with open(tmp_path, "wb") as tf:
            tf.write(data)
        os.chmod(tmp_path, 0o755)
        os.replace(tmp_path, bin_path)
    print(json.dumps({
        "ok": True,
        "arch": arch,
        "analyzeOnly": analyze_only,
        "region": {"status": "patched" if (not analyze_only) else reg_st, "offset": hex(reg_off)},
        "changed": changed,
    }))

if __name__ == "__main__":
    main()
`;
}

const BASE64_ONLY_RE = /^[A-Za-z0-9+/=]+$/;
const SAFE_FP_RE = /^[a-f0-9]{6,32}$/i;
const REMOTE_SWAP_TTL_MS = 120000;
const REMOTE_LAST_RESULT_TTL_MS = 180000;

function buildRemoteAccountSwapHookShell(swap) {
  if (!swap || !swap.tokenJsonB64 || !BASE64_ONLY_RE.test(swap.tokenJsonB64)) {
    throw new Error('无效的远端账号切换凭据编码');
  }
  const fp = SAFE_FP_RE.test(String(swap.tokenFingerprint || ''))
    ? String(swap.tokenFingerprint).toLowerCase()
    : 'unknown';

  // POSIX sh compatible (dash/bash/ash), strict `set -u` safe, ZERO writes to stdout,
  // ZERO secrets in process argv (decoded strictly through shell builtin printf -> stdin).
  return `
# --- Hakimi Remote SSH One-Shot Account Cold Swap ---
hakimi_tok_b64='${swap.tokenJsonB64}'
hakimi_tok_fp='${fp}'
hakimi_agy_pid=

hakimi_remote_agy_cli_running() {
  hakimi_agy_pid=
  hakimi_proc_root="\${HAKIMI_TEST_PROC_ROOT:-/proc}"
  for hakimi_p in "$hakimi_proc_root"/[0-9]*; do
    [ -r "$hakimi_p/cmdline" ] || continue
    hakimi_pid=\${hakimi_p##*/}
    [ "$hakimi_pid" != "$$" ] || continue
    hakimi_cmd=$({ tr '\\000' ' ' <"$hakimi_p/cmdline"; } 2>/dev/null) || continue
    [ -n "$hakimi_cmd" ] || continue
    hakimi_argv0=\${hakimi_cmd%% *}
    case \${hakimi_argv0##*/} in
      agy)
        hakimi_agy_pid=$hakimi_pid
        return 0
        ;;
    esac
    case " $hakimi_cmd " in
      *" --app_data_dir antigravity-cli "*|*" --app_data_dir=antigravity-cli "*)
        hakimi_agy_pid=$hakimi_pid
        return 0
        ;;
    esac
  done
  return 1
}

hakimi_check_remote_agy_cli() {
  if hakimi_remote_agy_cli_running; then
    hakimi_tok_b64=''
    unset hakimi_tok_b64
    agy_fail UNKNOWN "HAKIMI_REMOTE_AGY_CLI_RUNNING:$hakimi_agy_pid"
  fi
}

hakimi_write_remote_token() {
  hakimi_check_remote_agy_cli
  hakimi_log="\${agy_datadir:-/tmp}/hakimi-patch.log"
  mkdir -p "\${agy_datadir:-/tmp}" 2>/dev/null || true
  hakimi_gem_dir="$HOME/.gemini"
  mkdir -p "$hakimi_gem_dir" 2>>"$hakimi_log" || {
    hakimi_tok_b64=''
    unset hakimi_tok_b64
    agy_fail UNKNOWN "HAKIMI_REMOTE_SWAP_WRITE_FAILED:cannot create $hakimi_gem_dir"
  }
  chmod 700 "$hakimi_gem_dir" 2>/dev/null || true
  hakimi_tok_file="$hakimi_gem_dir/jetski-standalone-oauth-token"
  hakimi_tok_tmp="$hakimi_gem_dir/.jetski-standalone-oauth-token.hakimi.$$"
  rm -f "$hakimi_tok_tmp" 2>/dev/null || true
  if printf '%s' "$hakimi_tok_b64" | base64 -d >"$hakimi_tok_tmp" 2>>"$hakimi_log" ||
     printf '%s' "$hakimi_tok_b64" | base64 -D >"$hakimi_tok_tmp" 2>>"$hakimi_log" ||
     (command -v python3 >/dev/null 2>&1 && printf '%s' "$hakimi_tok_b64" | python3 -c 'import base64,sys; open(sys.argv[1],"wb").write(base64.b64decode(sys.stdin.read()))' "$hakimi_tok_tmp" 2>>"$hakimi_log"); then
    hakimi_first_ch=$(LC_ALL=C tr -d ' \\t\\r\\n' <"$hakimi_tok_tmp" 2>/dev/null | dd bs=1 count=1 2>/dev/null) || hakimi_first_ch=
    if [ -s "$hakimi_tok_tmp" ] && [ "$hakimi_first_ch" = '{' ] &&
       chmod 600 "$hakimi_tok_tmp" 2>>"$hakimi_log" &&
       mv -f "$hakimi_tok_tmp" "$hakimi_tok_file" 2>>"$hakimi_log"; then
      hakimi_xdg_cfg="\${XDG_CONFIG_HOME:-$HOME/.config}"
      rm -f "$hakimi_xdg_cfg/Antigravity/credential-user-scope" 2>/dev/null || true
      rm -f "$hakimi_gem_dir/cache/antigravity-keyring-unavailable" 2>/dev/null || true
      printf '[hakimi-account] swapped remote token (fp=%s)\\n' "$hakimi_tok_fp" >>"$hakimi_log" 2>&1
      hakimi_tok_b64=''
      unset hakimi_tok_b64
      return 0
    fi
  fi
  rm -f "$hakimi_tok_tmp" 2>/dev/null || true
  hakimi_tok_b64=''
  unset hakimi_tok_b64
  agy_fail UNKNOWN "HAKIMI_REMOTE_SWAP_WRITE_FAILED:failed to write remote oauth token file"
}

agy_start() {
  hakimi_write_remote_token
  AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1
  export AGY_CLI_FORCE_FILE_TOKEN_STORAGE
  hakimi_orig_agy_start
}
`;
}

function buildRemoteBootstrapHookShell(options = {}) {
  const spec = 'v2|region=1';
  const pyB64 = Buffer.from(getRemotePythonPatcherSource(), 'utf8').toString('base64');
  const swap = options && options.swap ? options.swap : null;
  const swapCheckLine = swap ? '\n  hakimi_check_remote_agy_cli' : '';
  const swapBlock = swap ? buildRemoteAccountSwapHookShell(swap) : '';

  // POSIX sh compatible (dash/bash/ash), strict `set -u` safe, ZERO writes to stdout!
  return `
# --- Hakimi Remote SSH Auto-Unlock (Region) ---
hakimi_want_spec='${spec}'
hakimi_py_b64='${pyB64}'

hakimi_can_patch() {
  command -v python3 >/dev/null 2>&1
}

hakimi_stamp_matches() {
  hakimi_stf="$1.hakimi_stamp"
  [ -f "$hakimi_stf" ] || return 1
  hakimi_cur=$(cat "$hakimi_stf" 2>/dev/null) || return 1
  [ "$hakimi_cur" = "$hakimi_want_spec" ]
}

hakimi_skip_matches() {
  hakimi_skf="$1.hakimi_skip"
  [ -f "$hakimi_skf" ] || return 1
  hakimi_sk=$(cat "$hakimi_skf" 2>/dev/null) || return 1
  hakimi_sz=$(wc -c <"$1" 2>/dev/null | tr -d ' ') || hakimi_sz=0
  [ "$hakimi_sk" = "$hakimi_want_spec|$hakimi_sz" ]
}

hakimi_patch_bin() {
  hakimi_target=$1
  [ -z "\${agy_serverpath:-}" ] || return 0
  [ -f "$hakimi_target" ] || return 0
  if hakimi_stamp_matches "$hakimi_target"; then
    return 0
  fi
  if hakimi_skip_matches "$hakimi_target"; then
    return 0
  fi
  hakimi_log="\${agy_datadir:-/tmp}/hakimi-patch.log"
  mkdir -p "\${agy_datadir:-/tmp}" 2>/dev/null || true
  if ! hakimi_can_patch; then
    printf '[hakimi] python3 not found; skipping remote patch for %s\\n' "$hakimi_target" >>"$hakimi_log" 2>&1
    return 0
  fi
  hakimi_py_file="\${agy_bindir:-/tmp}/.hakimi_patch.$$.py"
  if printf '%s' "$hakimi_py_b64" | base64 -d >"$hakimi_py_file" 2>>"$hakimi_log" ||
     python3 -c 'import base64,sys; open(sys.argv[1],"wb").write(base64.b64decode(sys.argv[2]))' "$hakimi_py_file" "$hakimi_py_b64" 2>>"$hakimi_log"; then
    if python3 "$hakimi_py_file" "$hakimi_target" >>"$hakimi_log" 2>&1; then
      printf '%s\\n' "$hakimi_want_spec" >"$hakimi_target.hakimi_stamp" 2>/dev/null || true
      rm -f "$hakimi_target.hakimi_skip" 2>/dev/null || true
    else
      hakimi_sz=$(wc -c <"$hakimi_target" 2>/dev/null | tr -d ' ') || hakimi_sz=0
      printf '%s|%s\\n' "$hakimi_want_spec" "$hakimi_sz" >"$hakimi_target.hakimi_skip" 2>/dev/null || true
      printf '[hakimi] patch failed (non-fatal) for %s\\n' "$hakimi_target" >>"$hakimi_log" 2>&1
    fi
  fi
  rm -f "$hakimi_py_file" 2>/dev/null || true
  return 0
}

hakimi_maybe_replace_unpatched() {
  [ -z "\${agy_serverpath:-}" ] || return 0
  [ -z "\${agy_rep_pid:-}" ] || return 0
  [ "\${agy_attach_only:-0}" != 1 ] || return 0
  hakimi_can_patch || return 0
  agy_read_disc || return 0
  agy_is_ls_pid "$agy_dpid" || return 0
  hakimi_exe=$(readlink "/proc/$agy_dpid/exe" 2>/dev/null) || hakimi_exe=
  if [ "$hakimi_exe" = "$agy_bin" ] && hakimi_stamp_matches "$agy_bin"; then
    return 0
  fi
  if [ "$hakimi_exe" = "$agy_bin" ] && hakimi_skip_matches "$agy_bin"; then
    return 0
  fi
  # Running server is unpatched or uses an outdated Hakimi spec: trigger Antigravity's native locked replace flow
  agy_rep_pid=$agy_dpid
  agy_rep_ver=$agy_dver
}

agy_check_paths() {
  set -- "$agy_root" "$agy_root/bin" "$agy_datadir" "$agy_daemon" "$agy_disc"
  [ -n "$agy_serverpath" ] || set -- "$@" "$agy_bindir" "$agy_bin"
  for agy_f do
    [ -e "$agy_f" ] || continue
    [ -O "$agy_f" ] ||
      agy_fail INSTALL_FAILED "$agy_f is not owned by you"
  done${swapCheckLine}
  hakimi_maybe_replace_unpatched || true
}

agy_prepare() {
  if [ -n "$agy_serverpath" ]; then
    agy_check_server_path
  else
    mkdir -p "$agy_bindir" 2>/dev/null ||
      agy_fail INSTALL_FAILED "cannot create $agy_bindir"
    agy_install
    hakimi_patch_bin "$agy_bin" || true
  fi
}
${swapBlock}`;
}

function decorateBootstrapScript(script, params = null) {
  if (typeof script !== 'string' || !script) return script;
  const swapId = typeof params?.displace?.hakimiSwapId === 'string'
    ? params.displace.hakimiSwapId.trim()
    : '';
  const swap = swapId ? consumePendingRemoteAccountSwap(swapId) : null;

  if (!swap && script.includes('hakimi_patch_bin()')) return script;

  let baseScript = script;
  if (swap) {
    if (!/\nagy_start\(\)\s*\{/.test(baseScript)) {
      throw new Error('bootstrapScript 缺少 agy_start() 锚点，已中止远端账号切换');
    }
    baseScript = baseScript.replace(/\nagy_start\(\)\s*\{/, '\nhakimi_orig_agy_start() {');
  }

  const hookShell = buildRemoteBootstrapHookShell({ swap });
  const anchor = '\nagy_main; exit $?';
  const idx = baseScript.lastIndexOf(anchor);
  if (idx >= 0) {
    return `${baseScript.slice(0, idx)}\n${hookShell}${baseScript.slice(idx)}`;
  }
  return `${baseScript}\n${hookShell}`;
}

// ============================================================================
// 3. Runtime SSH Session Registry, One-Shot Account Swap & Session-Routed RPC
// ============================================================================

const remoteSessions = new Map();
const remoteSessionRuntime = new Map();
const pendingRemoteAccountSwaps = new Map();
const remoteAccountSwitchInFlight = new Set();
const remoteLastSwitchResults = new Map();

function purgeExpiredRemoteAccountSwaps(now = Date.now()) {
  for (const [id, item] of pendingRemoteAccountSwaps.entries()) {
    if (!item || !Number.isFinite(item.expiresAt) || now > item.expiresAt) {
      pendingRemoteAccountSwaps.delete(id);
    }
  }
}

function stagePendingRemoteAccountSwap(payload = {}) {
  const now = Date.now();
  purgeExpiredRemoteAccountSwaps(now);
  const hostId = String(payload.hostId || '').trim();
  const tokenJsonB64 = String(payload.tokenJsonB64 || '').trim();
  if (!hostId) throw new Error('未指定 SSH 远端主机标识');
  if (!tokenJsonB64 || !BASE64_ONLY_RE.test(tokenJsonB64)) {
    throw new Error('无效的远端凭据编码');
  }
  for (const [existingId, item] of pendingRemoteAccountSwaps.entries()) {
    if (item?.hostId === hostId) {
      pendingRemoteAccountSwaps.delete(existingId);
    }
  }
  const swapId = crypto.randomBytes(16).toString('hex');
  const ttlMs = Number.isFinite(payload.ttlMs) && payload.ttlMs > 0 ? payload.ttlMs : REMOTE_SWAP_TTL_MS;
  const record = {
    swapId,
    hostId,
    label: String(payload.label || hostId),
    tokenJsonB64,
    tokenFingerprint: String(payload.tokenFingerprint || ''),
    targetId: String(payload.targetId || ''),
    targetEmail: String(payload.targetEmail || ''),
    createdAt: now,
    expiresAt: now + ttlMs,
  };
  pendingRemoteAccountSwaps.set(swapId, record);
  return { swapId, expiresAt: record.expiresAt };
}

function consumePendingRemoteAccountSwap(swapId, now = Date.now()) {
  if (!swapId || typeof swapId !== 'string') return null;
  purgeExpiredRemoteAccountSwaps(now);
  const record = pendingRemoteAccountSwaps.get(swapId);
  if (!record) return null;
  pendingRemoteAccountSwaps.delete(swapId);
  if (now > record.expiresAt) return null;
  return record;
}

function cancelPendingRemoteAccountSwap(swapId) {
  if (!swapId || typeof swapId !== 'string') return false;
  return pendingRemoteAccountSwaps.delete(swapId);
}

function isRemoteAccountSwitchInFlight(hostId) {
  if (!hostId) return false;
  return remoteAccountSwitchInFlight.has(String(hostId));
}

function recordRemoteSwitchResult(hostId, result) {
  if (!hostId || !result || typeof result !== 'object') return null;
  const rec = {
    ok: Boolean(result.ok),
    action: 'ssh-switch',
    hostId: String(hostId),
    label: String(result.label || hostId),
    ...(result.switchedTo ? { switchedTo: result.switchedTo } : {}),
    ...(result.error ? { error: String(result.error) } : {}),
    ...(result.code ? { code: String(result.code) } : {}),
    completedAt: result.completedAt || new Date().toISOString(),
  };
  remoteLastSwitchResults.set(String(hostId), rec);
  return rec;
}

function readRemoteSwitchResult(hostId, options = {}) {
  if (!hostId) return null;
  const key = String(hostId);
  const rec = remoteLastSwitchResults.get(key);
  if (!rec) return null;
  const ts = Date.parse(rec.completedAt);
  if (!Number.isFinite(ts) || Date.now() - ts > REMOTE_LAST_RESULT_TTL_MS) {
    remoteLastSwitchResults.delete(key);
    return null;
  }
  if (options.consume === true) {
    remoteLastSwitchResults.delete(key);
  }
  return rec;
}

function normalizeHttpsLoopbackOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost')) {
      return null;
    }
    return u.origin;
  } catch {
    return null;
  }
}

function recordRemoteSession(entry, sshSession, manager = null) {
  try {
    const hostId = entry?.hostId;
    if (!hostId || !sshSession) return null;
    const key = String(hostId);
    const origin = normalizeHttpsLoopbackOrigin(sshSession.url);
    const csrfToken = String(sshSession?.discovery?.csrfToken || '').trim();
    const info = {
      hostId: key,
      label: String(entry?.label || hostId),
      origin,
      csrfToken,
      pid: Number(sshSession?.discovery?.pid || 0) || null,
      lsVersion: String(sshSession?.discovery?.lsVersion || ''),
      socksPort: Number(sshSession?.socksPort || 0) || null,
      updatedAt: Date.now(),
    };
    remoteSessions.set(key, info);
    const prevRuntime = remoteSessionRuntime.get(key);
    remoteSessionRuntime.set(key, {
      manager: manager || prevRuntime?.manager || null,
      entry: entry || prevRuntime?.entry || null,
    });
    return info;
  } catch {
    return null;
  }
}

function forgetRemoteSession(hostId) {
  if (!hostId) return false;
  const key = String(hostId);
  remoteSessionRuntime.delete(key);
  remoteAccountSwitchInFlight.delete(key);
  for (const [swapId, item] of pendingRemoteAccountSwaps.entries()) {
    if (item?.hostId === key) pendingRemoteAccountSwaps.delete(swapId);
  }
  return remoteSessions.delete(key);
}

function getRemoteSession(hostId) {
  if (!hostId) return null;
  return remoteSessions.get(String(hostId)) || null;
}

function getRemoteManagerForHost(hostId) {
  if (!hostId) return null;
  return remoteSessionRuntime.get(String(hostId))?.manager || null;
}

function getRemoteEntryForHost(hostId) {
  if (!hostId) return null;
  const rt = remoteSessionRuntime.get(String(hostId));
  if (rt?.manager?.hosts && typeof rt.manager.hosts.get === 'function') {
    const live = rt.manager.hosts.get(String(hostId));
    if (live) return live;
  }
  return rt?.entry || null;
}

function parseRemoteAccountSwitchError(err) {
  const raw = String(err?.message || err || '').trim();
  const agyMatch = raw.match(/HAKIMI_REMOTE_AGY_CLI_RUNNING:(\d+)/);
  if (agyMatch) {
    return {
      code: 'REMOTE_AGY_CLI_RUNNING',
      recoverableReattach: true,
      message: `检测到远端主机正在运行 agy CLI（PID: ${agyMatch[1]}），请先在远端退出 agy 后再切换账号`,
    };
  }
  const writeMatch = raw.match(/HAKIMI_REMOTE_SWAP_WRITE_FAILED:([^\r\n]+)/);
  if (writeMatch) {
    return {
      code: 'REMOTE_SWAP_WRITE_FAILED',
      recoverableReattach: false,
      message: `写入远端凭据文件失败（${writeMatch[1].trim().slice(0, 120)}），请检查远端磁盘空间与权限后重试`,
    };
  }
  if (err?.code === 'CANCELLED' && err?.userCancelled) {
    return {
      code: 'CANCELLED',
      recoverableReattach: false,
      message: '已取消 SSH 认证，远端账号切换未完成',
    };
  }
  const cleaned = raw.replace(/[\r\n]+/g, ' ').slice(0, 180);
  return {
    code: String(err?.code || 'REMOTE_SWITCH_FAILED'),
    recoverableReattach: false,
    message: cleaned || '重启远端服务并切换账号失败',
  };
}

function resolveRemoteSwitchErrorDetail(err, label) {
  const parsed = parseRemoteAccountSwitchError(err);
  if (parsed.code === 'REMOTE_AGY_CLI_RUNNING' || parsed.code === 'REMOTE_SWAP_WRITE_FAILED' || parsed.code === 'CANCELLED') {
    return parsed.message;
  }
  try {
    const sshErrorText = require('./remote/sshErrorText');
    if (sshErrorText && typeof sshErrorText.userMessage === 'function' && err && typeof err === 'object' && err.code) {
      return sshErrorText.userMessage(err, label);
    }
  } catch {}
  return parsed.message;
}

function prepareRemoteHostAccountSwitch(options = {}) {
  const hostId = String(options.hostId || '').trim();
  if (!hostId) {
    return { ok: false, error: '未识别当前 SSH 远端主机' };
  }
  if (remoteAccountSwitchInFlight.has(hostId)) {
    return { ok: false, error: '正在切换该远端主机账号，请稍候…' };
  }

  const manager = options.manager || getRemoteManagerForHost(hostId);
  const entry = options.entry || getRemoteEntryForHost(hostId);
  const sessionInfo = getRemoteSession(hostId);
  if (!manager || !entry || entry.disposed) {
    return { ok: false, error: '远端 SSH 会话尚未就绪或已关闭，请重新连接后再试' };
  }
  if (entry.attempt || entry.stopPhase) {
    return { ok: false, error: '远端 SSH 连接正在变更中，请稍候重试' };
  }
  const liveDiscovery = entry.session?.discovery || null;
  const pid = Number(liveDiscovery?.pid || sessionInfo?.pid || 0);
  const version = String(liveDiscovery?.lsVersion || sessionInfo?.lsVersion || '').trim();
  if (!entry.session || !entry.connection || !Number.isInteger(pid) || pid < 1 || !version) {
    return { ok: false, error: '当前未连接到远端语言服务，请等待连接完成后重试' };
  }

  let staged;
  try {
    staged = stagePendingRemoteAccountSwap({
      hostId,
      label: entry.label || hostId,
      tokenJsonB64: options.tokenJsonB64,
      tokenFingerprint: options.tokenFingerprint,
      targetId: options.targetProfile?.id || '',
      targetEmail: options.targetProfile?.email || '',
    });
  } catch (err) {
    return { ok: false, error: err?.message || '准备远端账号切换任务失败' };
  }

  const server = { version, pid };
  const targetProfile = options.targetProfile || null;
  const win = options.win || null;
  const swapId = staged.swapId;
  remoteAccountSwitchInFlight.add(hostId);

  const runRestart = async () => {
    try {
      if (typeof options.onBeforeRestart === 'function') {
        try { await options.onBeforeRestart({ hostId, entry, targetProfile }); } catch {}
      }

      const old = entry.connection;
      entry.connection = undefined;
      entry.session = undefined;
      if (old) {
        const disposing = old.dispose?.();
        if (disposing && typeof manager.trackDisposal === 'function') {
          manager.trackDisposal(disposing);
        }
      }
      if (typeof manager.showPage === 'function') {
        manager.showPage(entry, { state: 'restarting' });
      }

      const displace = { kind: 'replace', server, hakimiSwapId: swapId };
      let canPrompt = true;
      try {
        const sshAskpass = require('./remote/sshAskpass');
        if (sshAskpass && typeof sshAskpass.canPrompt === 'function') {
          canPrompt = Boolean(sshAskpass.canPrompt());
        }
      } catch {}

      let newSession = null;
      if (typeof manager.connectOnce === 'function') {
        const promptParents = canPrompt && win && !win.isDestroyed?.() ? [win] : undefined;
        if (promptParents && manager.watchedParents && manager.closingWindows && !manager.watchedParents.has(win)) {
          manager.watchedParents.add(win);
          win.once?.('close', () => manager.closingWindows.add(win));
        }
        newSession = await manager.connectOnce(entry, false, promptParents, displace);
      } else if (typeof manager.connectEntry === 'function') {
        newSession = await manager.connectEntry(entry, {
          promptParent: win && !win.isDestroyed?.() ? win : undefined,
          displace,
        });
      } else if (typeof manager.restartServer === 'function') {
        await manager.restartServer(entry, server, win);
        newSession = entry.session || null;
      } else {
        throw new Error('当前版本 RemoteManager 缺少重启连接接口');
      }

      const swapWasConsumed = !pendingRemoteAccountSwaps.has(swapId);
      const newPid = Number(newSession?.discovery?.pid || entry.session?.discovery?.pid || 0);
      if (!swapWasConsumed || (newPid > 0 && newPid === pid)) {
        const errMsg = '远端语言服务未完成重启，账号未切换，请重试';
        recordRemoteSwitchResult(hostId, {
          ok: false,
          label: entry.label || hostId,
          code: 'REMOTE_SERVER_NOT_REPLACED',
          error: errMsg,
        });
        return { ok: false, code: 'REMOTE_SERVER_NOT_REPLACED', error: errMsg };
      }

      recordRemoteSwitchResult(hostId, {
        ok: true,
        label: entry.label || hostId,
        switchedTo: targetProfile,
      });
      if (typeof options.onSuccess === 'function') {
        try { await options.onSuccess({ hostId, entry, targetProfile, newSession }); } catch {}
      }
      if (typeof manager.afterConnect === 'function') {
        void manager.afterConnect(entry);
      }
      return { ok: true, hostId, label: entry.label || hostId, switchedTo: targetProfile, newPid };
    } catch (err) {
      cancelPendingRemoteAccountSwap(swapId);
      let remoteErr = err;
      try {
        const sshConn = require('./remote/sshConnection');
        if (sshConn && typeof sshConn.toRemoteError === 'function') {
          remoteErr = sshConn.toRemoteError(err);
        }
      } catch {}
      if (entry.disposed || (remoteErr?.code === 'CANCELLED' && !remoteErr?.userCancelled)) {
        return { ok: false, cancelled: true };
      }
      const parsed = parseRemoteAccountSwitchError(remoteErr);
      const detail = resolveRemoteSwitchErrorDetail(remoteErr, entry.label || hostId);
      recordRemoteSwitchResult(hostId, {
        ok: false,
        label: entry.label || hostId,
        code: parsed.code,
        error: detail,
      });
      if (parsed.recoverableReattach && typeof manager.reconnect === 'function' && win && !win.isDestroyed?.()) {
        try {
          await manager.reconnect(entry.hostId, entry.label, entry.configFile, win);
        } catch {}
      } else if (typeof manager.showPage === 'function') {
        manager.showPage(entry, {
          state: 'disconnected',
          detail,
        });
      }
      return { ok: false, code: parsed.code, error: detail };
    } finally {
      cancelPendingRemoteAccountSwap(swapId);
      remoteAccountSwitchInFlight.delete(hostId);
    }
  };

  return {
    ok: true,
    supported: true,
    remoteSwitching: true,
    hostId,
    hostLabel: entry.label || hostId,
    targetProfile,
    swapId,
    runRestart,
  };
}

function getRemoteBackendForSender(sender) {
  if (!sender) return null;
  try {
    const wb = require('./remote/windowBackends');
    if (wb && typeof wb.remoteBackendOf === 'function') {
      const info = wb.remoteBackendOf(sender);
      if (info && info.kind === 'ssh' && info.hostId) return info;
    }
  } catch {}
  return null;
}

function getRemoteBackendForWindow(win) {
  if (!win) return null;
  try {
    const wb = require('./remote/windowBackends');
    if (wb && typeof wb.remoteBackendOfWindow === 'function') {
      const info = wb.remoteBackendOfWindow(win);
      if (info && info.kind === 'ssh' && info.hostId) return info;
    }
  } catch {}
  return null;
}

function createRemoteSessionRequester(sender, sessionInfo, expectedOrigin = null) {
  const ses = sender?.session;
  const origin = normalizeHttpsLoopbackOrigin(expectedOrigin || sessionInfo?.origin);
  const csrfToken = String(sessionInfo?.csrfToken || '').trim();

  if (!ses || typeof ses.fetch !== 'function') {
    throw new Error('SSH 窗口 Electron session 不可用，无法通过代理访问远端语言服务');
  }
  if (!origin) {
    throw new Error('SSH 远端语言服务地址无效');
  }
  if (!csrfToken) {
    throw new Error('SSH 远端 CSRF Token 尚未就绪，请等待连接完成或重连');
  }

  return {
    origin,
    hostId: sessionInfo?.hostId || null,
    label: sessionInfo?.label || null,
    csrfToken,
    call: async (method, body = {}) => {
      const url = `${origin}/exa.language_server_pb.LanguageServerService/${method}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await ses.fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-codeium-csrf-token': csrfToken,
          },
          body: JSON.stringify(body || {}),
          signal: controller.signal,
          redirect: 'manual',
        });
        const text = await res.text();
        if (!res.ok) {
          throw new Error(`SSH Remote API HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        return JSON.parse(text);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

module.exports = {
  TARGET_REGION_FUNC,
  parseElf64,
  fileOffToVA,
  findElfGoFunctions,
  analyzeElfRegionUnlock,
  analyzeX64RegionInRange,
  patchElfBuffer,
  patchElfBinaryFile,
  getRemotePythonPatcherSource,
  buildRemoteAccountSwapHookShell,
  buildRemoteBootstrapHookShell,
  decorateBootstrapScript,
  stagePendingRemoteAccountSwap,
  consumePendingRemoteAccountSwap,
  cancelPendingRemoteAccountSwap,
  isRemoteAccountSwitchInFlight,
  recordRemoteSwitchResult,
  readRemoteSwitchResult,
  parseRemoteAccountSwitchError,
  prepareRemoteHostAccountSwitch,
  recordRemoteSession,
  forgetRemoteSession,
  getRemoteSession,
  getRemoteManagerForHost,
  getRemoteEntryForHost,
  getRemoteBackendForSender,
  getRemoteBackendForWindow,
  createRemoteSessionRequester,
};
