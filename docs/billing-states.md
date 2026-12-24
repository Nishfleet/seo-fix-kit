# Billing states

Generated from `shared/billing-states.js` by `npm run billing-states`. Edit that file, not this one.

Every move an order or plan can make is listed there. The webhook replay tests (`test/fix-pack-webhook-order.test.mjs` and `test/subscription-webhook-order.test.mjs`) fail if the code ever makes a move that is not on these charts.

## Fix Pack and Repair Sprint orders (`fix_requests.status`)

```mermaid
stateDiagram-v2
  [*] --> new
  new --> checkout_created
  new --> payment_failed
  new --> paid
  checkout_created --> payment_failed
  checkout_created --> paid
  checkout_created --> refunded
  checkout_created --> refund_failed
  checkout_created --> disputed
  payment_failed --> checkout_created
  payment_failed --> paid
  payment_failed --> refunded
  payment_failed --> refund_failed
  payment_failed --> disputed
  paid --> in_progress
  paid --> delivered
  paid --> refunded
  paid --> refund_failed
  paid --> disputed
  in_progress --> delivered
  in_progress --> refunded
  in_progress --> refund_failed
  in_progress --> disputed
  delivered --> refunded
  delivered --> refund_failed
  refund_failed --> refunded
  refund_failed --> disputed
  disputed --> paid
  disputed --> in_progress
  disputed --> refund_failed
  disputed --> refunded
  refunded --> disputed
```

## Pro and Agency plans (`offer_entitlements.status`)

```mermaid
stateDiagram-v2
  [*] --> active
  active --> on_hold
  active --> frozen
  active --> paused
  active --> failed
  active --> cancelled
  active --> canceled
  active --> expired
  active --> declined
  active --> inactive
  active --> plan_changed
  active --> refunded
  active --> disputed
  on_hold --> active
  on_hold --> paused
  on_hold --> failed
  on_hold --> cancelled
  on_hold --> canceled
  on_hold --> expired
  on_hold --> declined
  on_hold --> inactive
  on_hold --> plan_changed
  on_hold --> refunded
  on_hold --> disputed
  paused --> active
  paused --> on_hold
  paused --> failed
  paused --> cancelled
  paused --> canceled
  paused --> expired
  paused --> declined
  paused --> inactive
  paused --> plan_changed
  paused --> refunded
  paused --> disputed
  failed --> active
  failed --> on_hold
  failed --> paused
  failed --> cancelled
  failed --> canceled
  failed --> expired
  failed --> declined
  failed --> inactive
  failed --> plan_changed
  failed --> refunded
  failed --> disputed
  frozen --> active
  frozen --> cancelled
  frozen --> canceled
  frozen --> expired
  frozen --> declined
  frozen --> inactive
  frozen --> plan_changed
  frozen --> refunded
  frozen --> disputed
  cancelled --> refunded
  cancelled --> disputed
  canceled --> refunded
  canceled --> disputed
  expired --> refunded
  expired --> disputed
  inactive --> refunded
  inactive --> disputed
  disputed --> cancelled
```
