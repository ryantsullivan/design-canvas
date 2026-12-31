//! `canvas-chart` for a canvas page. `src/charts` in this repository is the TypeScript that loads it.
//!
//! It builds for `wasm32-unknown-unknown` and keeps nothing from one call to the next. The interface is that of
//! `canvas-metrics-wasm`: call `alloc` for a buffer, write a UTF-8 request into it, call `call`, read the answer from the
//! pointer and length packed into the result (pointer in the high 32 bits), and give both buffers back with `dealloc`.
//! [`canvas_chart::wire`] has the requests.

/// A buffer of `len` bytes for the page to write a request into.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Give a buffer back.
///
/// # Safety
/// `ptr` and `len` must come from `alloc`, or from the result of `call`, and be given back once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    // SAFETY: both `alloc` and `call` hand out boxed slices of exactly this length.
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) });
}

/// Answer the request in a buffer.
///
/// # Safety
/// `ptr` must point to `len` bytes that were written after `alloc`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn call(ptr: *const u8, len: usize) -> u64 {
    // SAFETY: promised by the caller.
    let request = unsafe { std::slice::from_raw_parts(ptr, len) };
    let answer = canvas_chart::wire::answer(&String::from_utf8_lossy(request));
    let answer = answer.into_bytes().into_boxed_slice();
    let len = answer.len() as u64;
    let ptr = Box::into_raw(answer).cast::<u8>() as usize as u64;
    ptr << 32 | len
}
