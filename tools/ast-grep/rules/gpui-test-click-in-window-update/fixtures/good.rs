// Fixed shapes: the view sits in moduo_ui::Root and clicks go through update_window.
fn log_out_warns(cx: &mut TestAppContext) {
    let window = cx.add_window(|window, cx| {
        let host = cx.new(|cx| Host::new(window, cx));
        moduo_ui::Root::new(host, window, cx)
    });
    let any: gpui::AnyWindowHandle = window.into();
    cx.update_window(any, |_, window, cx| window.click("avatar-menu", cx))
        .unwrap();
    // A window update without a click is fine.
    window.update(cx, |_, window, _| window.activate_window()).unwrap();
    // VisualTestContext::update takes no handle.
    vcx.update(|window, cx| window.click("avatar-menu", cx));
    // An entity update closure takes (this, cx).
    host.update(cx, |host, cx| host.click(cx));
}
