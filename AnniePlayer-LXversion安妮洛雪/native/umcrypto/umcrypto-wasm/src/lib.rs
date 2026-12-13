use std::slice;
use umc_qmc::QMCv2Cipher;

pub const KIND_QMC: u32 = 1;
pub const KIND_BITMAP: u32 = 1 << (KIND_QMC - 1);

pub enum Decoder {
    Qmc(QMCv2Cipher),
}

impl Decoder {
    pub fn decrypt(&self, buf: &mut [u8], offset: u64) {
        match self {
            Decoder::Qmc(cipher) => cipher.decrypt(buf, offset as usize),
        }
    }
}

pub struct Probe {
    pub kind: u32,
    pub footer_len: u32,
    pub plain_len: u32,
    pub ekey: Option<String>,
    pub suspected: bool,
}

const PLAIN_MAGICS: [&[u8]; 11] = [
    b"fLaC", b"ID3", b"OggS", b"RIFF", b"FORM", b"FRM8", b"DSD ", b"MAC ", b"wvpk", b"TTA1", b"MPCK",
];

fn head_is_plain_audio(head: &[u8]) -> bool {
    if head.len() >= 8 && &head[4..8] == b"ftyp" {
        return true;
    }
    if head.len() >= 2 && head[0] == 0xFF && (head[1] & 0xE0) == 0xE0 {
        return true;
    }
    PLAIN_MAGICS
        .iter()
        .any(|m| head.len() >= m.len() && &head[..m.len()] == *m)
}

pub fn probe(head: &[u8], tail: &[u8], total: u32) -> Option<Probe> {
    if let Ok(Some(metadata)) = umc_qmc::footer::from_byte_slice(tail) {
        let footer_len = metadata.size as u32;
        return Some(Probe {
            kind: KIND_QMC,
            footer_len,
            plain_len: total.saturating_sub(footer_len),
            ekey: metadata.ekey,
            suspected: true,
        });
    }
    if head.is_empty() || head_is_plain_audio(head) {
        return None;
    }
    Some(Probe {
        kind: KIND_QMC,
        footer_len: 0,
        plain_len: total,
        ekey: None,
        suspected: true,
    })
}

pub fn open(kind: u32, ekey: &[u8]) -> Option<Decoder> {
    match kind {
        KIND_QMC => QMCv2Cipher::new_from_ekey(ekey).ok().map(Decoder::Qmc),
        _ => None,
    }
}

#[no_mangle]
pub extern "C" fn um_alloc(len: usize) -> *mut u8 {
    let mut buffer = vec![0u8; len];
    let ptr = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    ptr
}

#[no_mangle]
pub extern "C" fn um_free(ptr: *mut u8, len: usize) {
    if ptr.is_null() || len == 0 {
        return;
    }
    unsafe {
        drop(Vec::from_raw_parts(ptr, len, len));
    }
}

#[no_mangle]
pub extern "C" fn um_kinds() -> u32 {
    KIND_BITMAP
}

#[no_mangle]
pub extern "C" fn um_probe(
    head: *const u8,
    head_len: usize,
    tail: *const u8,
    tail_len: usize,
    total: u32,
    out: *mut u32,
) -> i32 {
    if out.is_null() {
        return -1;
    }
    let head_bytes = if head.is_null() || head_len == 0 {
        &[][..]
    } else {
        unsafe { slice::from_raw_parts(head, head_len) }
    };
    let tail_bytes = if tail.is_null() || tail_len == 0 {
        &[][..]
    } else {
        unsafe { slice::from_raw_parts(tail, tail_len) }
    };
    let out = unsafe { slice::from_raw_parts_mut(out, 5) };
    match probe(head_bytes, tail_bytes, total) {
        Some(result) => {
            out[0] = result.kind;
            out[1] = result.footer_len;
            out[2] = result.plain_len;
            out[3] = result.ekey.as_ref().map(|k| k.len() as u32).unwrap_or(0);
            out[4] = 1;
            0
        }
        None => {
            out[0] = 0;
            out[1] = 0;
            out[2] = total;
            out[3] = 0;
            out[4] = 0;
            1
        }
    }
}

#[no_mangle]
pub extern "C" fn um_probe_ekey(tail: *const u8, tail_len: usize, out: *mut u8, cap: usize) -> u32 {
    if tail.is_null() || tail_len == 0 || out.is_null() || cap == 0 {
        return 0;
    }
    let bytes = unsafe { slice::from_raw_parts(tail, tail_len) };
    let ekey = match umc_qmc::footer::from_byte_slice(bytes) {
        Ok(Some(metadata)) => metadata.ekey.unwrap_or_default(),
        _ => return 0,
    };
    let raw = ekey.as_bytes();
    if raw.len() > cap {
        return 0;
    }
    unsafe {
        std::ptr::copy_nonoverlapping(raw.as_ptr(), out, raw.len());
    }
    raw.len() as u32
}

#[no_mangle]
pub extern "C" fn um_open(kind: u32, ekey: *const u8, ekey_len: usize) -> u32 {
    if ekey.is_null() || ekey_len == 0 {
        return 0;
    }
    let bytes = unsafe { slice::from_raw_parts(ekey, ekey_len) };
    match open(kind, bytes) {
        Some(decoder) => Box::into_raw(Box::new(decoder)) as usize as u32,
        None => 0,
    }
}

#[no_mangle]
pub extern "C" fn um_decrypt(handle: u32, data: *mut u8, len: usize, offset: u32) -> i32 {
    if handle == 0 || data.is_null() || len == 0 {
        return -1;
    }
    let decoder = unsafe { &*(handle as usize as *const Decoder) };
    let buffer = unsafe { slice::from_raw_parts_mut(data, len) };
    decoder.decrypt(buffer, offset as u64);
    0
}

#[no_mangle]
pub extern "C" fn um_close(handle: u32) {
    if handle == 0 {
        return;
    }
    unsafe {
        drop(Box::from_raw(handle as usize as *mut Decoder));
    }
}

#[no_mangle]
pub extern "C" fn um_version() -> u32 {
    2
}
