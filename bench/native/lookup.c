// x64 Windows. Minimal C Node-API declarations. Benchmark-only static name
// switch.
typedef void *h;
typedef unsigned long long size_t;
typedef h (*callback)(h, h);
__declspec(dllimport) int napi_get_cb_info(h, h, size_t *, h *, h *, h *);
__declspec(dllimport) int napi_get_value_string_utf8(h, h, char *, size_t,
                                                     size_t *);
__declspec(dllimport) int napi_create_uint32(h, unsigned int, h *);
__declspec(dllimport) int napi_create_function(h, const char *, size_t,
                                               callback, h, h *);

static h lookup(h env, h info) {
  size_t count = 1, len = 0;
  h argument = 0, result = 0;
  char bytes[16] = {0};
  if (napi_get_cb_info(env, info, &count, &argument, 0, 0) || count != 1)
    return 0;
  if (napi_get_value_string_utf8(env, argument, bytes, sizeof(bytes), &len) ||
      len != 8)
    return 0;
  size_t key;
  __builtin_memcpy(&key, bytes, 8);
  unsigned int id;
  switch (key) {
  case 0x31304c5153425444ULL:
    id = 1;
    break; // DTBSQL01
  case 0x5050415f54534145ULL:
    id = 2;
    break; // EAST_APP
  case 0x474f4c5f4e4f454eULL:
    id = 3;
    break; // NEON_LOG
  case 0x31474e494c4c4942ULL:
    id = 4;
    break; // BILLING1
  case 0x325f53524544524fULL:
    id = 5;
    break; // ORDERS_2
  case 0x31305f4548434143ULL:
    id = 6;
    break; // CACHE_01
  case 0x315354524f504552ULL:
    id = 7;
    break; // REPORTS1
  case 0x434954594c414e41ULL:
    id = 8;
    break; // ANALYTIC
  default:
    return 0;
  }
  if (napi_create_uint32(env, id, &result))
    return 0;
  return result;
}

h napi_register_module_v1(h env, h exports) {
  h fn = 0;
  if (napi_create_function(env, "lookup", 6, lookup, 0, &fn))
    return 0;
  return fn;
}
