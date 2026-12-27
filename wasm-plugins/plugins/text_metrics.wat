;; Deterministic Kaelox plugin: text_metrics
;; Computes weighted complexity score: (byte_len * 2) + (word_count * 5)
;; Zero host imports — pure, fuel-metered deterministic execution.
(module
  (memory (export "memory") 1)
  (func (export "run") (param $byte_len i64) (param $word_count i64) (result i64)
    (i64.add
      (i64.mul (local.get $byte_len) (i64.const 2))
      (i64.mul (local.get $word_count) (i64.const 5))
    )
  )
)
