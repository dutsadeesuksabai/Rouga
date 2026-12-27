// x64 Windows. Minimal C Node-API declarations. Benchmark-only static name switch.
#![no_std]
use core::ffi::c_void;
use core::ptr::null_mut;
type H = *mut c_void;
type Callback = unsafe extern "C" fn(H, H) -> H;
extern "C" {
    fn napi_get_cb_info(
        env: H,
        info: H,
        count: *mut usize,
        arg: *mut H,
        this: *mut H,
        data: *mut H,
    ) -> i32;
    fn napi_get_value_string_utf8(
        env: H,
        arg: H,
        bytes: *mut u8,
        size: usize,
        len: *mut usize,
    ) -> i32;
    fn napi_create_uint32(env: H, id: u32, result: *mut H) -> i32;
    fn napi_create_function(
        env: H,
        name: *const u8,
        size: usize,
        cb: Callback,
        data: H,
        result: *mut H,
    ) -> i32;
}
unsafe extern "C" fn lookup(env: H, info: H) -> H {
    let mut count = 1usize;
    let mut len = 0usize;
    let mut argument = null_mut();
    let mut result = null_mut();
    let mut bytes = [0u8; 16];
    if napi_get_cb_info(env, info, &mut count, &mut argument, null_mut(), null_mut()) != 0
        || count != 1
    {
        return null_mut();
    }
    if napi_get_value_string_utf8(env, argument, bytes.as_mut_ptr(), bytes.len(), &mut len) != 0
        || len != 8
    {
        return null_mut();
    }
    let key = (bytes.as_ptr() as *const u64).read_unaligned();
    let id = match key {
        0x31304c5153425444 => 1, // DTBSQL01
        0x5050415f54534145 => 2, // EAST_APP
        0x474f4c5f4e4f454e => 3, // NEON_LOG
        0x31474e494c4c4942 => 4, // BILLING1
        0x325f53524544524f => 5, // ORDERS_2
        0x31305f4548434143 => 6, // CACHE_01
        0x315354524f504552 => 7, // REPORTS1
        0x434954594c414e41 => 8, // ANALYTIC
        _ => return null_mut(),
    };
    if napi_create_uint32(env, id, &mut result) != 0 {
        return null_mut();
    }
    result
}
#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(env: H, _exports: H) -> H {
    let mut func = null_mut();
    if napi_create_function(env, b"lookup\0".as_ptr(), 6, lookup, null_mut(), &mut func) != 0 {
        return null_mut();
    }
    func
}
