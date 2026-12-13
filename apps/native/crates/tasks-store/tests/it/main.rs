//! Every integration test of `tasks-store` in one binary: one link instead of one per file.

mod support;

mod access;
mod device_copy;
mod live;
mod live_pump;
mod order;
mod pool;
mod pool_seq;
mod reads_review;
mod review;
mod store;
mod store_feed;
mod store_review;
mod store_writes;
mod writes_review;
mod writes_review2;
