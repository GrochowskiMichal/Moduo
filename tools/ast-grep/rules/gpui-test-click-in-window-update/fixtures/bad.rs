// Pre-fix shapes (NF-31's sign_out.rs): every `@flag` line must be reported.
fn log_out_warns(cx: &mut TestAppContext) {
    let window = cx.add_window(|window, cx| Host::new(window, cx));
    // @flag
    window.update(cx, |_, window, cx| window.click("avatar-menu", cx)).unwrap();
    // @flag
    window.update(cx, |_, window, cx| {
        window.click("log-out", cx);
    })
    .unwrap();
}
