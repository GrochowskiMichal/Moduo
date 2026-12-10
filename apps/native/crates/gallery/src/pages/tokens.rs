//! Every colour token as a swatch, the type roles, the spacing, radius and shadow ladders and
//! the icon ladder, all in the current appearance.

use moduo_tokens::Token;
use moduo_ui::mark::ModuoMark;
use moduo_ui::primitives::Overlays;
use moduo_ui::rune::{col, el, row, El};
use moduo_ui::{icon, style, text, theme, IconName, IconSize, TextRole};

use crate::parts::{block, line, rail, stack};
use crate::Gallery;

const COLORS: &[Token] = &[
    Token::Background,
    Token::Foreground,
    Token::Card,
    Token::Popover,
    Token::Muted,
    Token::MutedForeground,
    Token::SubtleForeground,
    Token::Primary,
    Token::PrimaryHover,
    Token::PrimaryForeground,
    Token::Ring,
    Token::Hairline,
    Token::Border,
    Token::Input,
    Token::StateHover,
    Token::StateActive,
    Token::StateActiveHover,
    Token::StateSelected,
    Token::StateSelectedRing,
    Token::Success,
    Token::Warning,
    Token::Danger,
    Token::Info,
    Token::Link,
    Token::Destructive,
    Token::ScrollThumb,
];

const ROLES: &[(TextRole, &str)] = &[
    (TextRole::Heading, "Heading · page titles"),
    (TextRole::Chrome, "Chrome · buttons and labels"),
    (
        TextRole::Body,
        "Body · titles, values, descriptions — Zażółć gęślą jaźń",
    ),
    (TextRole::Eyebrow, "Eyebrow · section labels"),
    (TextRole::Mono, "Mono · code only"),
];

const SPACING: &[Token] = &[
    Token::PadYSm,
    Token::PadY,
    Token::PadXSm,
    Token::PadX,
    Token::PanelPad,
    Token::PanelGap,
    Token::PanelInset,
    Token::CtrlHSm,
    Token::CtrlH,
    Token::CtrlHLg,
    Token::RowH,
    Token::HitMin,
];

const RADII: &[Token] = &[
    Token::RadiusSm,
    Token::RadiusMd,
    Token::RadiusLg,
    Token::RadiusXl,
];

const SHADOWS: &[Token] = &[
    Token::ShadowXs,
    Token::ShadowSm,
    Token::ShadowMd,
    Token::ShadowLg,
    Token::ShadowOverlay,
];

const SIZES: &[IconSize] = &[IconSize::Xs, IconSize::Sm, IconSize::Md, IconSize::Lg];

fn mono(s: &str) -> El {
    text::role_text(TextRole::Mono, s)
}

pub fn view(_: &Gallery, _: &mut Overlays) -> El {
    let swatch = theme::px(Token::CtrlHLg);
    let mut colors = line().items_start();
    for token in COLORS {
        colors = colors.child(
            col()
                .key(format!("swatch/{}", token.name()))
                .gap(theme::px(Token::PadYSm))
                .w(rail() / 2.0)
                .child(
                    el().w_full()
                        .h(swatch)
                        .radius(theme::px(Token::RadiusMd))
                        .border(1.0, theme::c(Token::Hairline))
                        .fill(theme::c(*token)),
                )
                .child(mono(token.name()).truncate()),
        );
    }

    let mut roles = stack();
    for (role, sample) in ROLES {
        roles = roles.child(text::role_text(*role, *sample));
    }

    let mut spacing = col().gap(theme::px(Token::PadYSm));
    for token in SPACING {
        spacing = spacing.child(
            row()
                .center_y()
                .gap(theme::px(Token::PanelGap))
                .child(el().w(rail() / 2.0).child(mono(token.name())))
                .child(
                    el().h(theme::px(Token::PadYSm))
                        .w(theme::px(*token))
                        .fill(theme::c(Token::Primary)),
                ),
        );
    }

    let mut radii = line();
    for token in RADII {
        radii = radii.child(
            el().size(swatch, swatch)
                .radius(theme::px(*token))
                .fill(theme::c(Token::StateActive))
                .border(1.0, theme::c(Token::Hairline)),
        );
    }

    let mut shadows = line().padding(theme::px(Token::PanelPad));
    for token in SHADOWS {
        shadows = shadows.child(style::with_shadow(
            el().size(swatch * 2.0, swatch * 2.0)
                .radius(theme::px(Token::RadiusLg))
                .fill(theme::c(Token::Card)),
            *token,
        ));
    }

    let mut icons = stack();
    for size in SIZES {
        let mut r = row()
            .center_y()
            .gap(theme::px(Token::PanelGap))
            .child(ModuoMark::new(*size).build());
        for name in IconName::ALL.iter().take(24) {
            r = r.child(icon::icon_in(*name, *size, Token::Foreground));
        }
        icons = icons.child(r);
    }

    col()
        .child(block("Colour", colors))
        .child(block("Type", roles))
        .child(block("Spacing", spacing))
        .child(block("Radius", radii))
        .child(block("Shadow", shadows))
        .child(block("Icons", icons))
}
