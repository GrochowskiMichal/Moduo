# Home widgets research: WidgetKit, Android, productivity dashboards, synthesis

Researched 2026-11-29 for Moduo's widget system: the Home dashboard on web and desktop, later shipped as native macOS and iOS WidgetKit widgets.

**Confidence labels**
- **[primary]**: read on the vendor's own page, here or in its DocC JSON or Markdown export.
- **[secondary]**: a third-party page, or an older mirror of a vendor page.
- **[snippet only]**: seen only in a search-result summary, never opened.
- **[derived]**: my own calculation or recommendation, not a sourced fact.
- **[unverified]**: could not be confirmed from a primary source.

Apple's pages render with JavaScript, so I read them through their DocC data, for example `developer.apple.com/tutorials/data/design/human-interface-guidelines/widgets.json` or `.../documentation/widgetkit/<page>.md`. The citations below give the canonical URLs.

---

## Lane 1 — Apple WidgetKit

### 1.1 Families and where each one appears [primary]

Sources:
- https://developer.apple.com/design/human-interface-guidelines/widgets (HIG, change log last entry October 13, 2026)
- https://developer.apple.com/documentation/widgetkit/developing-a-widgetkit-strategy
- https://developer.apple.com/documentation/widgetkit/widgetfamily

| Family | iPhone | iPad | Mac | Vision Pro | Watch |
|---|---|---|---|---|---|
| systemSmall | Home Screen, Today View, StandBy, CarPlay, Apple HomeView | Home Screen, Today View, **Lock Screen** | Desktop and Notification Center | Horizontal and vertical surfaces | — |
| systemMedium | Home Screen, Today View | Home Screen, Today View | Desktop and Notification Center | Surfaces | — |
| systemLarge | Home Screen, Today View | Home Screen, Today View | Desktop and Notification Center | Surfaces | — |
| systemExtraLarge | **Not supported** | Home Screen, Today View | Desktop and Notification Center | Surfaces | — |
| systemExtraLargePortrait | Not supported | Not supported | Not supported | Surfaces | — |
| accessoryCircular | Lock Screen | Lock Screen | No | Yes (strategy doc) | Complications and Smart Stack |
| accessoryRectangular | Lock Screen | Lock Screen | No | Yes (strategy doc) | Complications and Smart Stack |
| accessoryInline | Lock Screen | Lock Screen | No | No | Complications |
| accessoryCorner | No | No | No | No | Complications |

**API availability.** These come from the symbol metadata in the DocC JSON [primary]:
- systemSmall, systemMedium and systemLarge: iOS 14, macOS 11, visionOS 26.
- systemExtraLarge: iOS/iPadOS 15, macOS 14, visionOS 26.
- systemExtraLargePortrait: visionOS 26. The metadata also lists **iOS, iPadOS, macOS and Mac Catalyst 27.0**.
- accessoryCircular and accessoryRectangular: iOS 16, watchOS 9, visionOS 27.
- accessoryInline: iOS 16, watchOS 9.
- accessoryCorner: watchOS 9 only.

**Mac (Apple's support guide).** People reach the gallery by Control-clicking the wallpaper and choosing **Edit Widgets**. Control-clicking a placed widget offers **"Edit [widget]"**, **"Choose a different size"** and **"Remove Widget"**. Notification Center has its own Edit Widgets. An iPhone running iOS 17+ on the same Apple Account can lend its widgets ("Use iPhone widgets"). In System Settings › Desktop & Dock › Widgets, **"Dim widgets on desktop"** can be set to Automatically, Always (monochrome) or Never (full color). https://support.apple.com/guide/mac-help/add-and-customize-widgets-mchl52be5da5/mac [primary]

#### ⚠ Conflicts between Apple's own documents

I am reporting these as they stand, without picking a winner.

1. **Rendering modes on Mac.**
   - The HIG's rendering-mode table lists Mac as Full-color (Desktop and Notification Center), **Accented: "Not supported"**, and Vibrant (Desktop).
   - The strategy doc says *"On Mac, it uses the accented rendering mode. On older versions of macOS, it uses the fullColor or vibrant modes."*
   - The Liquid Glass article says the Home Screen tinting rules apply on *"iPhone, iPad, Mac, and Apple Watch"*, and that *"Tints primary and accented content white in iOS and macOS."*
   - Treat the Mac as needing all three modes.
2. **Light and dark on the iPhone Home Screen.**
   - The HIG says light and dark appearances are full color, while clear and tinted are accented.
   - The strategy doc says the small widget *"uses the accented rendering mode for light and dark appearances, and fullColor on devices running iOS and iPadOS 18 or older."*
   - Design for both modes.
3. **systemExtraLargePortrait.** The HIG and the strategy doc say Vision Pro only. The symbol metadata lists iOS, iPadOS and macOS 27.0. The symbol may exist there without any placement context that uses it.
4. **Accessory widgets on Vision Pro.** The strategy doc and the metadata say yes for circular and rectangular. The HIG's accessory table has no Vision Pro column.

### 1.2 Point sizes [primary, HIG Specifications]

**iPhone** (width × height, pt):

| Screen (portrait) | Small | Medium | Large | Circular | Rectangular | Inline |
|---|---|---|---|---|---|---|
| 430×932, 428×926 | 170×170 | 364×170 | 364×382 | 76×76 | 172×76 | 257×26 |
| 414×896 | 169×169 | 360×169 | 360×379 | 76×76 | 160×72 | 248×26 |
| 414×736 | 159×159 | 348×157 | 348×357 | 76×76 | 170×76 | 248×26 |
| 393×852, 390×844 | 158×158 | 338×158 | 338×354 | 72×72 | 160×72 | 234×26 |
| 375×812, 360×780 | 155×155 | 329×155 | 329×345 | 72×72 | 157×72 | 225×26 |
| 375×667 | 148×148 | 321×148 | 321×324 | 68×68 | 153×68 | 225×26 |
| 320×568 | 141×141 | 292×141 | 292×311 | N/A | N/A | N/A |

**iPad.** Device size is shown first, canvas size in brackets. iPadOS renders at canvas size and then scales down.

| Screen (portrait) | Small | Medium | Large | Extra large |
|---|---|---|---|---|
| 768×1024, 744×1133 | 120×120 (141) | 260×120 (305.5×141) | 260×260 | 540×260 (634.5×305.5) |
| 810×1080 | 124×124 | 272×124 | 272×272 | 568×272 |
| 820×1180, 834×1194 | 136×136 | 300×136 | 300×300 | 628×300 |
| 834×1112 | 132×132 | 288×132 | 288×288 | 600×288 |
| 954×1373*, 970×1389* | 162×162 | 350×162 | 350×350 | 726×350 |
| 1024×1366 | 160×160 (170) | 356×160 (378.5×170) | 356×356 | 748×356 (795×378.5) |
| 1192×1590* | 188×188 | 412×188 | 412×412 | 860×412 |

\* Display Zoom set to "More Space".

**Vision Pro** (pt, with mm at 100% in brackets):
- Small: 158×158 (268×268 mm)
- Medium: 338×158
- Large: 338×354
- Extra large: 450×338
- Extra large portrait: 338×450 (574×763 mm)
- People can scale a widget from 75% to 125%.

**Apple Watch Smart Stack:** from 152×69.5 pt (40 mm) to 198×81.5 pt (49 mm Ultra 3).

**Mac: the HIG does not publish point sizes.** It notes only that *"widgets use smaller margins on the desktop on Mac and on the Lock Screen, including in StandBy."* I found no primary-source numbers for macOS. Fantastical's Mac help uses grid notation instead: small 2x2, medium 2x4, large 4x4, extra large 4x8 [primary, vendor doc].

**Size geometry, from the tables above** [derived]:
- A medium widget is two smalls plus one gap: the gap is 24 pt on iPhone (364 = 2×170 + 24) and 36 pt on iPad (356 = 2×160 + 36).
- Large is about 2×2 smalls.
- Extra large is 2×2 smalls wide by one large tall (748 = 2×356 + 36). Its ratio is about 2.1:1.
- So in units of **half a small**: small = 2×2, medium = 4×2, large = 4×4, extra large = **8×4**.
- Expo's docs call extra large "6x4". That doesn't match Apple's numbers [secondary, wrong].

### 1.3 Rendering modes, backgrounds, Liquid Glass [primary]

- **The three modes** (`WidgetRenderingMode`: `fullColor`, `accented`, `vibrant`) are available from iOS 16, macOS 13, watchOS 9 and visionOS 26. Read them from `@Environment(\.widgetRenderingMode)`.
- **Which families get which modes:**
  - All system families support all three.
  - accessoryCircular, accessoryInline and accessoryCorner: accented and vibrant only, no fullColor.
  - accessoryRectangular: all three.
  - Source: https://developer.apple.com/documentation/widgetkit/preparing-widgets-for-additional-contexts-and-appearances
- **Accented.** The system removes the background, puts the views into an **accent group** (`.widgetAccentable()`) and a primary group, and tints both groups white on iPhone, iPad and Mac. The background becomes a tint, or Liquid Glass in the clear appearance.
- **Images under Liquid Glass:**
  - Opaque images are tinted a single white.
  - Transparent content and gradients keep their opacity and are tinted white.
  - Use `widgetAccentedRenderingMode` (`accented`, `desaturated`, `accentedDesaturated`, `fullColor`).
  - Reserve `fullColor` for media such as album art or book covers.
  - Source: https://developer.apple.com/documentation/widgetkit/optimizing-your-widget-for-accented-rendering-mode-and-liquid-glass
- **Tinted and clear, by date.**
  - Tinted (accented) Home Screen widgets came with iOS/iPadOS 18. The HIG change log for June 10, 2024 says "Updated to include guidance for accented widgets in iOS 18".
  - The clear appearance belongs to Liquid Glass. The current HIG and the Liquid Glass article describe it, and the HIG change log for December 16, 2025 updated guidance for all platforms.
- **Vibrant.** Used on the Lock Screen, in StandBy in low light, and on the Mac desktop (current HIG table). The system desaturates the widget:
  - The finer point that the Mac desktop widget is full color when people interact with it and turns vibrant and monochrome when they switch to apps comes from the **older HIG mirror** [secondary]. Apple's Mac support guide confirms the "Dim widgets on desktop" setting.
  - Pixel *opacity* sets the blur strength.
  - Pixel *brightness* sets vibrancy.
  - Use opaque greys rather than white at reduced opacity.
- **Appearances (HIG).** People choose light, dark, clear or tinted on the iPhone and iPad Home Screen. Clear means desaturated, translucent, Liquid Glass. Tinted means desaturated plus the person's chosen tint. StandBy and CarPlay scale up the small widget and remove its background. StandBy at night is monochrome red.
- **Removable background.** Wrap the background in `.containerBackground(for: .widget) { … }`, available iOS 17, macOS 14, watchOS 10 and visionOS 1.
  - Without it, Xcode overlays a warning on the widget.
  - Opting out with `.containerBackgroundRemovable(false)` (iOS 15, macOS 12) *"excludes your widget from the widget gallery in contexts that require a removable background"*, such as the iPad Lock Screen and StandBy.
  - `showsWidgetContainerBackground` tells you whether the background is currently shown.
  - Source: https://developer.apple.com/documentation/widgetkit/displaying-the-right-widget-background
- **Unsuitable contexts.** `disfavoredLocations(_:for:)` (iOS 17) moves a widget to the gallery's "Other" section for a given `WidgetLocation`:
  - carPlay, iPhoneWidgetsOnMac, homeScreen, lockScreen, smartStack, standBy, watchFace.
- **Mac fonts.** *"When people place an iPhone widget on a Mac desktop, the system renders it using iOS font metrics"*, whereas a native Mac widget uses macOS sizing. Check text sizes on both.

### 1.4 Interactivity limits [primary]

Source: https://developer.apple.com/documentation/widgetkit/adding-interactivity-to-widgets-and-live-activities

- **Only `Button` and `Toggle` backed by an App Intent** are interactive.
  - `Button(intent:)` needs iOS 17 or macOS 14.
  - Families that allow them: systemSmall through systemExtraLarge, systemExtraLargePortrait, and accessoryCircular and accessoryRectangular on iPhone and iPad.
  - Tapping anywhere else opens the app through `widgetURL` or `Link`.
- **Links.** `Link` works from systemSmall up. *"In iOS 16 and macOS 13 or earlier versions, only large and extra-large widgets can use Link."* (strategy doc)
- **Only one tap target** applies to inline accessory widgets. That is Apple's only rule of this kind: Apple sets no tap-target limit on small widgets. The "1 target on small" rule comes from Microsoft (see §3.10).
- **No scrolling and no text input.** *"Widgets typically present read-only information and don't generally support interactive elements such as scrolling lists or text input."* (Creating a widget extension)
- **No web views.** *"Widgets can't use UIKit or AppKit views wrapped with UIViewRepresentable or NSViewRepresentable."* That excludes WKWebView.
  - https://developer.apple.com/documentation/widgetkit/swiftui-views [primary]
  - Apple forum threads also say WKWebView rendering in a widget is not supported, but the search snippet did not say which thread holds the engineer's reply [snippet only]. Candidates: https://developer.apple.com/forums/thread/763835 and https://developer.apple.com/forums/thread/652042
- **Allowed views.** The "SwiftUI views for widgets" page [primary] lists only these:
  - **Text and images:** Text (and dynamic dates such as `Text(date, style: .timer/.relative)`, which update without a reload), Image, Label, Link.
  - **Interaction:** Button, Toggle.
  - **Layout:** HStack, VStack, ZStack, LazyH/VStack, LazyH/VGrid, GridItem, ForEach, Group, GroupBox, Section, OutlineGroup, Spacer, Divider, GeometryReader.
  - **Shapes and paint:** Rectangle, RoundedRectangle, Circle, Ellipse, Capsule, Path, ContainerRelativeShape, Color, the gradients, Canvas, AnyView.
  - ProgressView and Gauge are **not** on that page, although they are commonly used [unverified].
  - A map has to be pre-rendered as an image, for example with `MKMapSnapshotter` in the provider [snippet only].
- **How an interaction runs:**
  - The intent's `perform()` runs in the extension process, or in the app process for `LiveActivityIntent`, `AudioPlaybackIntent`, or `openAppWhenRun`.
  - When it returns, WidgetKit **always reloads the timeline**.
  - `Toggle` updates optimistically. Write to the shared store, sync, then reload. On failure, flip it back and show an error in the widget.
  - Use `invalidatableContent()` for views that wait on the result. This matters most for iPhone widgets on a Mac, where the intent travels to the phone.
- **Locked device.** *"On a locked device, buttons and toggles are inactive"* until the person authenticates.
- **Accessory widgets** follow complication rules and should not be *"an additional way for people to launch into your app"*.

### 1.5 Updates and budget [primary]

Sources:
- https://developer.apple.com/documentation/widgetkit/keeping-a-widget-up-to-date
- https://developer.apple.com/documentation/widgetkit/updating-widgets-with-widgetkit-push-notifications
- https://developer.apple.com/documentation/widgetkit/making-network-requests-in-a-widget-extension

- **The budget.** Each widget *instance* gets its own budget over a learned 24-hour window. *"For a widget the user frequently views, a daily budget typically includes from 40 to 70 refreshes … roughly … every 15 to 60 minutes."* Timeline entries should be *"at least about 5 minutes apart"*.
- **Free reloads.** These don't count against the budget:
  - while the app is in the foreground, or has an active audio or navigation session, or is Now Playing;
  - when the widget performs an app intent (button or toggle) or an animation;
  - on a locale change, or a change to Dynamic Type or accessibility settings;
  - StandBy refreshes, which run at a system-defined rate.
- **Refresh policies:** `.atEnd`, `.never` and `.after(date)`. The app triggers reloads with `WidgetCenter.shared.reloadTimelines(ofKind:)` or `reloadAllTimelines()`. Use `getCurrentConfigurations` to skip instances that don't need it.
- **WidgetKit push** (`WidgetPushHandler`, iOS/macOS/watchOS/visionOS **26**) makes APNs reload the timelines. These pushes are *budgeted and opportunistic, and "doesn't replace timeline updates"*. Broadcast channel pushes can't update widgets.
- **Network access.** The extension can make network requests while it is producing a snapshot or timeline. For larger fetches use a background `URLSession` with `onBackgroundURLSessionEvents`. Widgets have network and location access; Live Activities don't.
- **Server load.** A timeline that reloads at a fixed `after(date)` can make many devices hit the server at the same moment. Apple warns about this.
- **Animations** run up to 2 s (HIG).

### 1.6 Data sharing, configuration, relevance, previews [primary]

- **Shared storage.** *"The extension target and your app are part of the same app group … your app can download data and store it in a database in the shared container … then a widget can access the database."* (strategy doc)
- **What the system renders.** WidgetKit stores an archived view representation of each timeline entry. It *"can't run your code or update data bindings at the time it renders your widget"*.
- **Configurable widgets.** Use `AppIntentConfiguration` with a `WidgetConfigurationIntent` and an `AppIntentTimelineProvider` (iOS 17, macOS 14). Parameter types generate the edit UI automatically:
  - `String` gives a text field, `Int` a number pad, `AppEnum` a fixed list, `AppEntity` a dynamic list.
  - The parameter order in code is the order shown in the editor.
  - People reach it through "Edit Widget" on a long press (iOS) or Control-click (Mac).
  - Source: https://developer.apple.com/documentation/widgetkit/making-a-configurable-widget
- **Gallery, placeholder and privacy:**
  - `getSnapshot` with `isPreview` gives the gallery preview, which must be quick and can use sample data.
  - `placeholder(in:)` gives a generic skeleton: HIG says *"rectangles of different widths to suggest lines of text, and circles or squares in place of glyphs."*
  - `privacySensitive()` and `redacted(reason:)` hide content on a locked device. The Data Protection entitlement keeps the whole widget as a placeholder until unlock.
- **Smart Stacks and relevance.** Stacks support manual swiping, Smart Rotate and Widget Suggestions. The timeline provider's `relevance()` (`WidgetRelevance`, iOS 18, macOS 15) and RelevanceKit help the system rank widgets.
  - "A stack contains up to 10 same-size widgets" and "Smart Stacks aren't available on the Lock Screen" come only from an **older HIG mirror** [secondary]: https://unpkg.com/apple-hig-mcp@1.1.3/content/widgets.md
  - The current "Increasing the visibility of widgets in Smart Stacks" page did not download, so it is unread.
- **Editing on iPad** [primary]. Touch and hold until the apps jiggle, tap **Edit**, then **Add Widget**. In the gallery, *"swipe left and right through the style and size options"* and tap **Add Widget**. Long-press a placed widget for **Edit Widget** or **Edit Stack**, where Smart Rotate and Widget Suggestions can be toggled. https://support.apple.com/guide/ipad/add-edit-and-remove-widgets-ipadb0de8630/ipados
  - Resizing a placed widget by dragging a corner handle (iOS/iPadOS 18) was **not confirmed** from a primary source [unverified].

### 1.7 HIG design rules [primary]

- **Margins.** *"16 points for most widgets"*. *"Margins of 11 points can work well"* for tight groupings of graphics, buttons or background shapes. Mac desktop, Lock Screen and StandBy use smaller margins. Use `ContainerRelativeShape` so inner corners match the widget's.
- **Text.** Keep it **11 pt or larger**. Never rasterize text. Dynamic Type runs from Large to AX5 on iOS. Use the system font and SF Symbols.
- **Density.**
  - *"Small widgets use their limited space to typically show a single piece of information while larger sizes support additional layers of information and actions."*
  - *"Avoid expanding a smaller widget's content to simply fill a larger area."*
  - *"Sparse layouts can make the widget seem unnecessary, while overly dense layouts are less glanceable."*
- **One purpose.** Show only what serves the widget's main purpose. For example, *"all Calendar widgets display a person's upcoming events"*, with the range growing as the widget gets bigger.
- **Logos.** Apple does **not** ban them. *"People seldom need your logo"*, but if content comes from several sources, *"a small logo in the top-right corner is sufficient."*
- **Mirroring (important for Moduo).** *"Avoid mirroring your widget's appearance within your app. Including an element in your app that looks like your widget but doesn't behave like it can confuse people."*
- **Interactions.** *"Offer simple, relevant functionality and reserve complexity for your app."* *"Avoid creating app-like layouts in your widgets."* Every tap should deep-link to the right place in the app.
- **Freshness.** Prefer content that changes through the day. Show a "last updated" line if people look more often than you can refresh. Don't hide stale data behind a placeholder.
- **Color.** Don't rely on color alone for meaning: tinted, clear and vibrant modes remove it.
- **Gallery copy.** Start the description with a verb ("Keep track of your upcoming events and meetings"). Give all sizes of a widget one shared description.

### 1.8 Controls and Live Activities [primary]

- **Controls** (`ControlWidget`: iOS 18, macOS **26**, watchOS 26) are buttons or toggles with a symbol, a title and an optional value.
  - They live in Control Center, on the Lock Screen and on the Action button. *"On Mac, people can also place controls on the menu bar."*
  - They update when used, when the app reloads them, or by push. They don't use timelines.
  - Sources: https://developer.apple.com/design/human-interface-guidelines/controls, strategy doc.
- **Live Activities** are for events with a start and an end, *"that don't exceed eight hours"*.
  - They use ActivityKit, not timelines, and have no network or location access.
  - Lock Screen margin is 14 pt, animations are capped at 2 s, and compact and minimal presentations must fit a 28 pt circle.
  - On Mac they appear in the **menu bar**, mirrored from iPhone. *"In macOS 27.3 and later, you can also create Live Activities for your Mac app."*
  - After ending, one can stay on the Lock Screen or Mac menu bar for up to 4 hours.
  - Source: https://developer.apple.com/design/human-interface-guidelines/live-activities
  - This fits a Moduo "meeting in progress" or focus-timer surface.

---

## Lane 2 — Android app widgets

Sources [primary]:
- https://developer.android.com/develop/ui/views/appwidgets/layouts
- https://developer.android.com/develop/ui/compose/glance/create-app-widget
- https://developer.android.com/develop/ui/compose/glance/build-ui
- https://developer.android.com/develop/ui/views/appwidgets
- https://developer.android.com/docs/quality-guidelines/widget-quality
- https://developer.android.com/design/ui/mobile/guides/widgets/sizing
- https://developer.android.com/design/ui/mobile/guides/widgets/layouts
- https://developer.android.com/design/ui/mobile/guides/widgets/adapt

### 2.1 Cell sizing

- *"Many handsets offer a 5x4 grid."* Cell size varies by device.
- The Pixel 4 estimate in the docs:

| Cells | Portrait (dp) | Landscape (dp) |
|---|---|---|
| 1x1 | 57×102 | 127×51 |
| 2x1 | 130×102 | 269×51 |
| 4x1 | 276×102 | 554×51 |
| 5x2 | 349×220 | 697×117 |
| 5x4 | 349×455 | 697×250 |
| n×m | **(73n − 16) × (118m − 16)** | **(142n − 15) × (66m − 15)** |

- Use the portrait widths for the min/max *width* attributes and the landscape heights for the *height* attributes.
- The older "70n − 30" formula did **not** appear on the current pages.

### 2.2 Size attributes

- **`targetCellWidth` / `targetCellHeight`** (Android 12+) set the default size in cells. `minWidth` / `minHeight` in dp is the fallback for Android 11 and lower.
- **`minResizeWidth` / `minResizeHeight`** set the smallest usable size.
- **`maxResizeWidth` / `maxResizeHeight`** (12+) are a *recommended* maximum. The widget can still end up larger.
- **`resizeMode`** is `horizontal|vertical|none`.
- **`updatePeriodMillis`**: *"no more than once an hour"* is recommended. I did not retrieve a hard 30-minute floor [unverified on current pages].
- **Other attributes:** `widgetFeatures="reconfigurable|configuration_optional"` (default configuration from 12+), `previewLayout` (12+; generated previews on 15+), `description` (12+), and `widgetCategory` (only `home_screen` is valid from Android 5.0).

### 2.3 Responsive layouts

- **Responsive (Android 12+).** Pass `RemoteViews(Map<SizeF, RemoteViews>)`, for example `{150×100: small, 150×200: tall, 215×100: wide}`. The launcher picks a layout without waking the app.
- **Exact layouts.** Read `OPTION_APPWIDGET_SIZES` in `onAppWidgetOptionsChanged`. That is typically 2 sizes on phones (portrait and landscape) and 4 on foldables.
- **Glance `SizeMode`:**
  - `Single` is the default: one layout.
  - `Responsive(setOf(DpSize…))` renders once per bucket, picks the best fit, and falls back to the smallest.
  - `Exact` recomposes on every resize and is slower.
  - The layout reads its size from `LocalSize.current`.
- **Weather example:** small 180×110, medium 270×110, large 270×280 dp, used across 3x2 to 5x4 cells. *"Rearrange the layout to show more content as the widget grows. Don't scale text and icons linearly."* (WL-4)

### 2.4 Interactivity (differs from Apple)

- **Stateful buttons.** `CheckBox`, `Switch` and `RadioButton` arrived in Android 12. *"The widget is still stateless. Your app must store the state."* Use `setCompoundButtonChecked` and `setOnCheckedChangeResponse`.
- **Scrolling.** **Scrolling lists are allowed**: collection widgets, or Glance `LazyColumn`, which maps to `ListView`.
  - Snap scrolling needs Android 17 and Glance 1.3.0-alpha02.
  - **Lists don't scroll in Android Auto or car widgets.**
  - Tier-1 widgets should support vertical scrolling for collections (WL-5).
- **Actions.** Glance offers `actionRunCallback`, `actionStartActivity` and `onCheckedChange`. Receivers have a **10-second** limit, so longer work goes to `WorkManager`.
- **Rendering.** `RemoteViews` only, with no custom views. Glance composables are not Compose UI.
- **Bitmap memory cap.** Images are limited to `6 × width × height` bytes per widget, enforced from Android 17.

### 2.5 Design and quality

- **Corners.** `system_app_widget_background_radius` is *"never larger than 28 dp"*. Inner radius = system radius − widget padding. Tier 1 must use the system radius.
- **Touch targets.** At least **48×48 dp** (WL-4.2). *"The system can scale touch targets for desktop or car screens."*
- **Fill the bounds.** The widget fills its grid area edge to edge with no custom outer padding (WL-1). Container padding is shown in Google's Figma Canonical Builder but no dp value appears on the pages I read [not found].
- **Tier 1:**
  - resizable to 2x1 plus at least two of 1x1, 2x2, 4x2 and 4x4;
  - a consistent header (icon always, title when there's room, actions that fit the context);
  - light and dark themes plus dynamic color;
  - the loading-state spec, with errors shown in the widget;
  - configuration through the system rather than a custom entry point.
- **Tier 2:**
  - empty and zero states must scale without sparse areas, and show a call to action before sign-in (WT-1);
  - a manual refresh when data changes faster than the UI updates (WT-2).
- **Tier 3 failures** (what makes a widget "low quality"):
  - content that is consistently stale (WT-3);
  - the widget does not update after an action in the widget (WT-3.1) or a related action in the app (WT-3.2);
  - cropped content (WT-4);
  - no preview (WD-4.3).
- **Canonical layouts:** text, text + image, search toolbar, toolbar, text-and-image list, **checklist**, action list, full-bleed image, image grid. Samples are in android/platform-samples.
- **Other surfaces.** Widgets are coming to Android Auto, cars and **desktop ("Googlebook")**. Build them with Glance, keep them responsive, and offer a version without scrolling.

---

## Lane 3 — Productivity dashboards and widget products

| Product | Size system | What each size shows | Edit, arrange and configure | Interactivity | Source and confidence |
|---|---|---|---|---|---|
| **Things 3** | iPhone small and medium (support page); S/M/L per a search snippet [snippet only]; iPad adds **extra-large "Up Next"** and **double-wide "List"**; Mac desktop and Notification Center (macOS 14+) | Any list (Today, Upcoming, project, area, tag, or list + tag filter); Up Next = schedule; Lock Screen: List, Progress ring, New To-Do | Per-widget list picker; Plus button on/off and destination; per-widget **Checkbox** setting; widget appearance separate from the app's | Checkbox completes the to-do and is on by default; off → tap opens the app [primary]. "All widgets except Up Next" and "iOS 17+, Things 3.19" [snippet only]. No calendar events in widgets (*"can't ensure … up to date"*) | https://culturedcode.com/things/support/articles/2803567/ [primary]; https://culturedcode.com/things/blog/2023/09/interactive-widgets-and-more [snippet only]; macOS 26 widget styles in 3.22 [snippet only] |
| **Todoist** | iPhone Tasks S/M/L; Productivity M; Add Task S; Mac Today Tasks any size, Productivity S/M; 6 Lock Screen widgets | Tasks: a view, project, label or filter; Productivity: daily and weekly goals, Karma | Edit Widget › View (Today, Upcoming, project, label, filter); Add Task presets; **on Mac only the size can change** (Control-click) | Complete from **medium and large** Tasks on iOS 17 (not small); Mac Today Tasks: click the circle | https://www.todoist.com/help/articles/use-a-todoist-widget-on-an-apple-device-ptRdme [primary] |
| **Fantastical** | Mac: 17 widgets, small 2x2, medium 2x4, large 4x4, **extra large 4x8**; iOS: 16 widgets S/M/L + Lock Screen | Up Next (S/M) = next item with details; Event List S/M/L; Calendar month S/L, two months M; Event List + Calendar M/L/XL; Action = one quick-add/search button | Right-click › Edit Fantastical: calendar sets, appearance, weather, quick-action button | Action widget only (docs are silent on others) | https://flexibits.com/fantastical/help/widgets-and-extensions [primary]; https://flexibits.com/fantastical-ios/help/widgets [snippet only] |
| **Notion Home** | Not a widget grid. Home is now **a sidebar tab with sections**: Upcoming events, Recents, Favorites, Agents, Teamspaces, Shared, Private, Notion apps; My Tasks pinned at the bottom | Each section is a list | ••• per section: **Show N items, Move up/down, Hide, add a section (e.g. a database view), reset** | Lists, open on click | https://www.notion.com/help/home-and-my-tasks [primary]. The older full-page Home with show/hide widgets (Greeting, Upcoming events, My tasks, Recently visited = 20 pages) [snippet only] |
| **Linear Dashboards** | Insights shown as **chart, table or metric block**; grid, sizing and resize **not documented** | One insight per tile; global dashboard filters plus per-insight filters | "Add to dashboard" from an insight's menu; one insight can sit on many dashboards; owner; Personal, team or workspace; **Enterprise** plan | Click a slice or metric to open the issues behind it; "Refresh data" | https://linear.app/docs/dashboards [primary] |
| **Linear Pulse** | A feed, not widgets | Project and initiative updates; tabs For me, Popular, Recent | Daily or weekly Inbox summaries around **6:00 AM local**; admin default can be overridden per user; personal custom feeds | **Audio digest** ("Play") in Inbox summaries | https://linear.app/docs/pulse [primary]. Linear My Issues **not researched** |
| **Sunsama** | No home-screen widget on desktop (a public roadmap request exists) | Mac menu-bar dropdown: upcoming events, today's tasks, quick links | Toggle; timer with or without seconds; show the focused task's name | Pause timer, take a break, join a meeting, **complete a task** from the menu bar | https://help.sunsama.com/docs/usage-guides/menu-bar [snippet only] |
| **Akiflow** | Desktop menu bar (Cmd+Y) + iOS widgets incl. Lock Screen (Nov 2024) | Today's ongoing and upcoming tasks, time slots, events | Settings › Shortcuts and General | Join the next call, **mark tasks done**; iOS quick-create widget | https://product.akiflow.com/articles/4927965-menu-bar ; https://akiflow.featurebase.app/en/changelog/iphone-mobile-new-widgets-including-lockscreen [snippet only] |
| **Amie** | macOS menu bar calendar; iOS widgets exist (sizes not found) | Upcoming events | Settings › Desktop › Enable Menu Bar Calendar; pick calendars | Join a video call from the dropdown | https://amie.so/documentation/desktop/menubar [snippet only] |
| **Morgen** | iOS: "4 Morgen widgets for Up Next views" + Quick Create; no Mac widget or menu bar info found | Up Next schedule | iOS jiggle → + → Morgen | Quick Create opens event creation | https://www.morgen.so/guides/morgen-on-ios-android [snippet only] |
| **Raycast** | Floating **Notes** window (fixed width, height fits content) + menu-bar icon; **My Schedule** shows the current or next event in the menu bar (default "Never") | Note content; next event | Hotkeys; ⌘P switches notes; pin notes | Join meeting, dismiss event, open schedule | https://www.raycast.com/blog/raycast-notes ; https://manual.raycast.com/calendar [snippet only] |
| **Itsycal** | Menu-bar month grid (up to 2 months) + agenda (range up to 14 or 31 days) | Events | Customizable menu-bar text; text size | ⌘J joins the first active virtual meeting | https://www.mowglii.com/itsycal/versionhistory [snippet only] |
| **Windows 11 Widgets Board** | **small / medium / large**, declared in the provider manifest (pixel sizes not published) | Small = 1 key item or interaction; medium = more; large = more or one immersive topic | Pin from the board; "Customize widget" → `$host.isSettingsPayload` view; host passes `widgetSize` and `hostTheme` | **Touch-target caps: small 1, medium 2–3, large ≤3–4**; `Action.Execute` → provider `OnActionInvoked`; `Action.OpenUrl`; HTML **web widgets** are allowed (with a JSON fallback) | https://learn.microsoft.com/en-us/windows/apps/design/widgets/widgets-design-fundamentals [primary]; https://learn.microsoft.com/en-us/windows/apps/develop/widgets/widgets-create-a-template [primary] |
| **macOS gallery** | S/M/L/XL | — | Edit Widgets → search or category → click or drag to the desktop → Done; Control-click: Edit, Choose a different size, Remove; Dim widgets: Automatically / Always / Never | Buttons and toggles (macOS 14+) | Apple support [primary], §1.1 |
| **iPadOS editing** | S/M/L/XL + Lock Screen | — | Jiggle → Edit → Add Widget → swipe through sizes → Add; long-press → Edit Widget or Edit Stack | Buttons and toggles | Apple support [primary], §1.6 |

**Windows numbers worth borrowing** [primary]:
- 16 px margin.
- **48 px header ("attribution area")**.
- 4 px gutters, spacing in multiples of 4.
- Type ramp: caption 12/16, body 14/20, body large 18/24, subtitle 20/28, title 28/36.
- Avatar sizes: 96, 48, 32, 24.
- Small and medium widgets are surfaced more often in the feed.

**Patterns across these products** [derived]:
- **Task widgets** all use list + filter configuration (Things, Todoist), and their main action is **checkbox completion**.
  - Both disable it somewhere: Things in Up Next, Todoist in small.
  - The small widget is either a count or progress ring, or a single "add" button.
- **Calendar widgets** center on "Up Next": the next event + countdown + join. They grow into list + month at larger sizes.
- **Desktop-first apps** (Sunsama, Akiflow, Amie, Raycast, Itsycal) put their "glance" surface in the **menu bar**, not in desktop widgets. The actions there are join meeting, complete task and control a timer.
- **Configuration** happens on the widget ("Edit widget" or Control-click), never through a separate settings page. That matches Android's WS-4 and Windows' settings-payload approach.

---

## Lane 4 — Synthesis for Moduo [derived throughout]

### (a) WidgetKit families mapped to a desktop web grid

The unit is a cell **half a small widget wide**. The proposed cell is **80 px with a 16 px gap**. Size in px = cells × 80 + (cells − 1) × 16.

| Web size (cols×rows) | px at 80/16 | Closest native | Native pt for comparison | Notes |
|---|---|---|---|---|
| 1×1 | 80×80 | accessoryCircular | 72–76 | Only for compact slots such as a status bar or dock; not a Home tile |
| 2×1 | 176×80 | accessoryRectangular | 157–172 × 68–76 | Compact strip (next event, counter) |
| 4×½ or a single line | — | accessoryInline | 225–257 × 26 | Text only; fits a top or bottom bar, not Home |
| **2×2 Small** | 176×176 | systemSmall | 155–170 (iPhone), 120–188 (iPad) | One fact or one next item |
| **4×2 Medium** | 368×176 | systemMedium | 329–364 × 155–170; 260–412 × 120–188 | Header + about 3 rows |
| **4×4 Large** | 368×368 | systemLarge | 329–364 × 345–382; 260–412 square | Header + about 6–7 rows |
| **8×4 Extra large** | 752×368 | systemExtraLarge (iPad, Mac) | 540–860 × 260–412 | Two panes (list + calendar) |
| (6×4, 2×4, 4×6 …) | — | **none** | — | Web-only sizes would have no native twin. Avoid them if parity matters, or mark them "web only" |

**How close the 80/16 web sizes come to native** (web ÷ native − 1, width/height):

| Device | Small | Medium | Large | XL |
|---|---|---|---|---|
| iPhone 430/428 | +4/+4% | +1/+4% | +1/−4% | — |
| iPhone 393/390 | +11/+11% | +9/+11% | +9/+4% | — |
| iPhone 375×812 | +14/+14% | +12/+14% | +12/+7% | — |
| iPad 1024×1366 (device) | +10/+10% | +3/+10% | +3/+3% | +1/+3% |
| iPad 834×1194 (device) | +29% | +23–29% | +23% | +20–23% |
| iPad 1192 "More Space" | −6% | −11/−6% | −11% | −13/−11% |

- The *proportions* match closely. The *absolute* sizes are off by roughly −13% to +29% depending on the device, because iPhone gaps are 24 pt and iPad gaps 36 pt. No single cell/gap pair matches every device.
- Native widgets scale their content to fit anyway. So design web tiles to the **proportions** and to a density budget, and test the native layout at the smallest size (iPad 120 pt small, iPhone 141–148 pt small).
- **Open question:** at Moduo's minimum 1024 px window, does an 8×4 tile (752 px) fit once the sidebar and right panel are open? The shell width tokens were not checked.

### (b) Density per size

Built from: HIG 16 pt margin, 11 pt minimum text, Android's 48 dp touch target, Microsoft's target caps (small 1, medium 2–3, large 3–4), and Moduo row heights still to be set.

| Size | Usable area (16 margin) | Content budget | Actions |
|---|---|---|---|
| Small 2×2 | ~144×144 | One headline value or the next item (title + time) + ≤2 secondary lines; no list. Apple: *"typically show a single piece of information"* | Tap anywhere opens the deep link. At most **one** inline action (Microsoft rule; Todoist and Things drop checkboxes here or in Up Next). Prefer none |
| Medium 4×2 | ~336×144 | Optional 20–24 px header + **3 rows** at about 36–40 px, or a split (big number on the left, 2–3 rows on the right) | 2–3 targets: per-row toggle (complete) + header "+" (open quick-add in the app) |
| Large 4×4 | ~336×336 | Header + **6–7 rows** at about 44 px, or a month grid + 2–3 rows | 3–4 targets in Microsoft's terms; Apple has no cap, but *"avoid app-like layouts"* |
| XL 8×4 | ~720×336 | Two panes, for example a 6-row list beside a mini calendar or day timeline | Same rules as each pane |

**Rules for every size:**
- Text never below 11 pt / 11 px.
- Every row is a deep link.
- No scrolling, because WidgetKit can't scroll. Show "+N more" instead.
- Grow by *showing more* (more rows, a longer time range), not by scaling things up.
- Empty state: a sentence + one call to action, filling the tile.
- Stale state: a "Updated 10:42" line.
- Signed-out state: "Sign in to see …".

### (c) Glanceable vs actionable

What the platforms allow in common: a **deep link** (tap to open), a **button or toggle that runs a predefined action with parameters already filled in** (WidgetKit App Intent, Glance callback or CheckBox, Windows `Action.Execute`), and **no text input or scrolling** (Apple).

Proposed tiers:
1. **Glance only.** Counts, next event, a pinned note excerpt, progress, unread senders.
2. **Single-step, reversible action with no input.**
   - Complete or uncomplete a task.
   - Toggle the focus timer.
   - Join a meeting (a URL link).
   - Mark a chat thread read.
   - Snooze a mail thread to a fixed preset.
   - Each needs an optimistic state, plus rollback and an error line.
3. **Anything that needs input or confirmation opens the app.** Examples: reply, create with a title, reschedule to a chosen date, delete. "Add" buttons open quick-add in the app.

| Module | Glanceable (S) | Actionable (M/L) | Opens the app |
|---|---|---|---|
| Tasks: Today / Up next | Count due today + next task | Checkbox per row (complete), "+" | Edit, reschedule, add with a title |
| Calendar: Up next / Agenda | Next event + `Text(.relative)` countdown | Join link on the current or next meeting; L = agenda, XL = agenda + week grid | Create or move an event |
| Mail | Unread count / VIP senders | Archive or mark read? (risky, needs undo; consider glance only) | Reading, replying |
| Notes | Pinned or recent note title + excerpt | — | Editing |
| Contacts | Favourites / follow-ups due | "Done" on a follow-up | Calling or writing (links out) |
| Chat | Unread mentions | Mark read | Replying |
| Focus / timer | Remaining time (`Text(.timer)`, no reloads) | Start / pause toggle | Also a natural **Control** and **Live Activity** (menu bar on Mac) |

### (d) Separating the data snapshot from the renderer

One snapshot can drive a web renderer and a SwiftUI renderer. Three working models of this split already exist:
- **Microsoft Adaptive Cards** split a **template** (layout JSON with `$when` conditions on `$host.widgetSize`, `hostTheme`, `isSettingsPayload`) from a **data** payload. The host evaluates both, and the provider can push new data alone. [primary]
- **Expo Widgets.** A widget is a **pure, synchronous function of `(props, environment)`**. The environment holds `widgetFamily`, `date`, `colorScheme`, `widgetRenderingMode` and `configuration`.
  - The app sends `updateSnapshot(props)` or `updateTimeline([{date, props}])`.
  - Buttons return new props.
  - Images go to a shared App Group directory.
  - Source: https://docs.expo.dev/versions/v57.0.0/sdk/widgets/ [primary vendor doc]
- **WidgetKit** itself: `TimelineEntry` (date + data) → SwiftUI view, archived; App Group store; intents reload the timeline; push reload. **Glance** is similar: `provideGlance` loads data, and the UI reads `LocalSize`.

**Proposed contract**, one per widget kind and kept in `_shared/contracts`:

```
WidgetSnapshot {
  kind: "tasks.today" | "calendar.upNext" | ...      // closed vocabulary
  instanceId, configHash
  family: "small"|"medium"|"large"|"xl"|"accessoryRect"|"accessoryCircular"|"inline"
  generatedAt, staleAfter                              // drives the "Updated hh:mm" line
  entries: [{ date, relevance?, payload }]             // future entries, e.g. one per event boundary
  actions: [{ id, kind: "toggleTaskComplete"|"joinMeeting"|..., params, optimistic: {...} }]
  deepLinks: { root, perItem }                         // moduo:// URLs
  state: "ok"|"empty"|"signedOut"|"error"
}
```

**Renderers.** The React tile and the SwiftUI view are both pure functions of `(payload, env)`, where `env = {family, renderingMode: fullColor|accented|vibrant, colorScheme, redacted: placeholder|privacy|none, isPreview}`:
- **Accent groups.** Mark accent elements in the design tokens so the SwiftUI side can apply `.widgetAccentable()`, and the web side can preview tinted and clear appearances.
- **Placeholder and redacted.** Give `payload = null` and the same layout skeleton on both sides.
- **No full-colour images** outside media.
- **Backgrounds** belong only in a removable container.

**Where snapshots come from:**
- A server-side **snapshot endpoint** (`GET /widgets/{kind}?family&config`, built from Supabase). The web Home and the WidgetKit extension (from `getTimeline`, network allowed) call the same endpoint.
- Alternatively, the desktop or iOS app writes the latest snapshots into the **App Group** on every sync, so the extension reads them offline and spends no budget.
- On a server change, send a **WidgetKit push** (iOS/macOS 26) or call `reloadTimelines(ofKind:)` while the app is open.
- Pre-compute timelines (calendar boundaries, task due times) and use `Text(date, style:)` for countdowns, so the budget of about 40–70 reloads a day isn't spent on clocks.

**Actions as a closed vocabulary.** Each action kind maps to:
- a web handler;
- one App Intent struct (`ToggleTaskCompleteIntent(taskId)`) with parameters already filled;
- a Glance callback later.

The server stays the source of truth. The intent writes, then the timeline reloads.

---

## Open questions and gaps

- **Packaging.** How a **Tauri** macOS app would bundle a WidgetKit extension, App Group, entitlements and signing was not researched. It probably needs a native Swift extension target alongside the Tauri bundle [unverified].
- **Mac sizes.** The HIG publishes no macOS point sizes. Measure them at runtime with GeometryReader in a test extension before fixing the web grid against Mac.
- **Smart Stacks** page unread. The "10 widgets per stack" figure is secondary.
- **Drag-to-resize** of placed widgets on iOS/iPadOS 18+ is unverified.
- **Not researched:** Linear My Issues.
- **Snippet only:** Amie, Morgen, Akiflow, Sunsama, Raycast and Itsycal details.
- **For the designer:** the **"avoid mirroring" rule** in the HIG. A Home tile that looks like a native widget should *behave* like one, with the same tap targets and actions, or be visibly different from it. This is his call.
