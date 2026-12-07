use moduo_ui::rune::{self, col, row, Cx, El};
use moduo_ui::{icon, style, text, theme, IconName, IconSize, TextRole, Token};

#[derive(Default)]
struct State {
    count: u32,
}

fn view(s: &State, _: &mut Cx<State>) -> El {
    let button = style::state_layer(
        row()
            .key("press")
            .h(theme::px(Token::CtrlH))
            .px(moduo_ui::sp(3.0))
            .gap(moduo_ui::sp(2.0))
            .center_y()
            .radius(theme::px(Token::RadiusMd))
            .focusable(true)
            .child(icon::icon_in(IconName::Plus, IconSize::Sm, Token::Foreground))
            .child(text::role_text(TextRole::Chrome, format!("Pressed {}", s.count)))
            .on_press(|s: &mut State| s.count += 1),
        style::Tone::Raised,
        false,
    );
    col()
        .w_full()
        .h_full()
        .padding(moduo_ui::sp(6.0))
        .gap(moduo_ui::sp(3.0))
        .fill(theme::c(Token::Background))
        .child(text::role_text(TextRole::Eyebrow, "Tasks"))
        .child(text::role_text(TextRole::Heading, "Moduo on Rune"))
        .child(text::role_text(TextRole::Body, "Geist, tokens and lucide icons."))
        .child(button)
}

fn main() {
    rune::run(moduo_ui::spec("Moduo", (1280.0, 840.0), State::default, view));
}
