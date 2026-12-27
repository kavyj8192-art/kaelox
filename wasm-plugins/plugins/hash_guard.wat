;; Deterministic Kaelox plugin: hash_guard
;; Computes non-negative rolling checksum step: ((seed * 31) + value) & 0x7fffffff
(module
  (memory (export "memory") 1)
  (func (export "run") (param $seed i64) (param $value i64) (result i64)
    (i64.and
      (i64.add
        (i64.mul (local.get $seed) (i64.const 31))
        (local.get $value)
      )
      (i64.const 0x7fffffff)
    )
  )
)
