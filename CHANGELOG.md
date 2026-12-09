# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.5.20] - 2026-12-09

### Fixed

- Gyms on the multi-location booking form that have a label but no ClubWorx API key (for example Surry Hills on the She Fights Back site) now inherit credentials from the default location, so She Fights Back dates and free-trial booking work instead of showing “no free trial class available”.
- Multi-location gym cards no longer split words mid-label on narrow phones (e.g. “Northern Beaches” wrapping as “Norther / n / Beaches”). Labels wrap at spaces instead.

## [3.5.19] - 2026-12-09

### Fixed

- Programme-locked booking shortcodes such as `[clubworx_trial_booking program="sfb"]` now offer every configured gym (same as the master form) instead of only the page’s default location. Pass a single `account="slug"` to keep one gym locked.

## [3.5.18] - 2026-12-09

### Fixed

- Review booking summary labels and values now use Form Design text colours, so they stay readable on dark themes instead of rendering as near-black on black.

## [3.5.17] - 2026-12-09

### Fixed

- Mobile booking form date strip no longer crushes day labels into single-character wraps. Days scroll horizontally with fixed-width chips, shorter availability text, and no mid-word breaking.

## [3.5.16] - 2026-12-09

### Fixed

- Timetable no longer lists Private Training sessions (matched case-insensitively in the class name).

## [3.5.15] - 2026-12-09

### Fixed

- Active booking step “1” badge stays readable when Form Design focus colour is light/white (uses primary button colours, stronger list-style reset).

### Changed

- Timetable matches the KMDI-style week grid: grouped filters (All / Adults / Kids & Teens / Women), day-header columns, stacked time/title/detail class cards with category colour washes, and a Sunday note — while keeping the Happening now / Up next banner.

## [3.5.14] - 2026-12-09

### Changed

- Timetable shortcode matches the booking form design language: accent hover/selected fills on filters, choice-style class rows, a clearer “Today” highlight, and a mobile day strip that focuses one day at a time. Theme isolation now uses admin timetable colour tokens instead of hardcoding white backgrounds.

## [3.5.12] - 2026-12-09

### Added

- Trial booking shortcode can lock a programme with `program="women"` (also `adults`, `teens`, `kids`, and aliases such as `sfb` / `she-fights-back`). The form shows only that programme and continues into the date/session cascade.

### Changed

- Clearer multi-step booking UI: active progress step is filled with the Form Design accent, days that have classes fill with that accent, the current Class-step block is highlighted, and steps / choice blocks fade when advancing.
- Programme cards use a fixed 2-column / 4-column grid so labels no longer overflow or overlap on narrow layouts. Details step headings no longer show a browser focus ring; form rows and Back / Continue actions stay aligned on small widths.

## [3.5.11] - 2026-12-09

### Changed

- Trial booking form uses a multi-step layout (Class → Details → Review), matching the getting-started flow: gym/programme cards, age group when needed, a four-week date strip, then session times. Master shortcode still offers location cards; location-specific shortcodes keep a locked gym and that location’s schedule.
- Multi-step cards, progress, review summary, and back buttons use the same per-location Form Design colours (and theme integration) as the rest of the booking form.

## [3.5.10] - 2026-12-09

### Fixed

- She Fights Back and Northern Beaches free-trial booking failed while Sydney Adult Trial classes worked. ClubWorx marks those sessions `free_class: false`, so the v2 bookings API returns "This event is for Members only", but the same classes still have prospect (free trial) spaces on the ClubWorx website calendar. The plugin now reads bookable classes from `/websites/{domain}/calendar/data?prospect_spaces_available=1` and books via `/websites/{domain}/free_trials`, which is the same path ClubWorx's own free-trial calendar uses. Sydney trial sessions keep working. Optional per-location "ClubWorx website domain" setting (auto-detected from the location name when blank).

## [3.5.9] - 2026-12-02

### Fixed

- Northern Beaches free-trial booking failed with "The booking service did not respond." ClubWorx refused the class because it is for members only (`free_class` is false; the account has no free trial session this week). The form was offering All Levels anyway, and the plugin returned HTTP 502, which Cloudflare replaced with its bad-gateway page. The trial form now only lists classes ClubWorx marks as a free class, and a ClubWorx refusal is returned as HTTP 422 with ClubWorx's own message.

## [3.5.8] - 2026-12-02

### Fixed

- Northern Beaches (and Sydney) trial bookings failed with a Cloudflare HTML page pasted into the form: "ClubWorx did not accept the booking: <!DOCTYPE html>...". Cloudflare blocks `POST /wp-json/clubworx/v1/bookings` before WordPress sees it. The form now posts to `/trial-booking`, and an HTML or proxy error is no longer shown to the visitor.
- On location pages the trial form was a narrow stack of rounded black cards on the section photo, with a large gap under the heading. The shortcode no longer reserves space for a header it does not render, and a theme-integrated form fills its column as one panel.

## [3.5.7] - 2026-12-02

### Changed

- The contact form heading is "Contact Us". The space between the location field and the details is a single 1rem gap. The thank-you sentence is white so it stays readable on a dark page.

## [3.5.6] - 2026-12-02

### Fixed

- Sydney (and any other location) trials that ClubWorx accepted were missing from that location's admin list. The database upgrade that adds the `account` column was registered too late to run, so the insert failed and the location tab's query returned nothing. The column is added before each save, older rows whose request names a location are filed under that location, and each location tab counts only its own submissions.
- Northern Beaches free-trial form showed no adult classes. That location has no event named "Trial" (Sydney does). When a location has no trial-named class, the form now offers beginner adult classes (All Levels and Core Skills) and still hides advanced, private, sparring and combatives sessions. Locations that publish a trial class are unchanged.
- Teens over 13 ignored classes that live only in the teens schedule (for example "Teens (13+)" and "Teens (12-17)"), so that age group could show no days. Those classes are included now. Adult combatives are not offered as a teen class.

### Changed

- Booking form spacing is tighter on theme-integrated pages, where section padding and the gap between sections were stacking into large empty bands.
- Age group, day, and class fields ease open with GSAP and push the fields below them down, instead of popping in.
- The confirmation popup no longer offers "Continue to What to Expect" or sends the visitor to another page. The button is Close.

## [3.5.5] - 2026-11-27

### Changed

- Version bump (no functional changes from 3.5.4).

## [3.5.4] - 2026-11-27

### Fixed

- Release packaging: 3.5.3 was tagged on a commit still labelled 3.5.1, so no installable zip was published and WordPress could not find the update. This release re-publishes the 3.5.3 changes under a new version.

## [3.5.3] - 2026-11-27

### Fixed

- Prospect "status is invalid": when ClubWorx rejects the status, the plugin now reads the account's own statuses (`/prospect_statuses`) and retries with the first one (cached 24 hours per location), falling back to no status if the list cannot be read.

## [3.5.2] - 2026-11-27

### Fixed

- **"Error creating new prospect: status is invalid."**: prospect statuses are customised per ClubWorx account, so "Initial Contact" can be rejected. The prospects endpoint now retries without a status (it is optional) and remembers that for the location for 24 hours.
- Prospects that ClubWorx rejects are no longer stored locally or emailed as if they had been created.

## [3.5.1] - 2026-11-27

### Fixed

- **Misleading "ClubWorx integration error"**: the booking form now shows the real reason (no matching class, timetable unreachable, ClubWorx rejected the booking, or contact details not saved) instead of one generic message. Full detail is logged to the browser console.
- If the prospect cannot be created in ClubWorx, the booking stops with that error instead of continuing with a made-up contact key that ClubWorx always rejects.

## [3.5.0] - 2026-11-27

### Added

- **Facebook (Meta) Pixel tracking**: new per-location "Facebook Pixel ID" field under Settings → Analytics.
  - Works with any tagging mode (none, GA4, GTM) and for the booking, master and contact forms.
  - Sends `Lead` on every form submission and `Schedule` when a trial class is booked (with an `eventID` for future server-side deduplication).
  - Loads the pixel library only if it isn't already on the page; `PageView` is sent only when the plugin loaded the library itself, to avoid double counting with GTM or other plugins.

## [3.4.0] - 2026-11-26

### Added

- **Contact form shortcode** `[clubworx_contact_form]`: collects first name, last name, email and phone and creates a ClubWorx prospect via `clubworx/v1/prospects`.
  - Location dropdown like the master booking form; optional `account="slug-one,slug-two"` (or `all`). With a single location the dropdown is hidden and the location preselected.
  - Inline thank-you message after submit (no redirect); attribution tracking and analytics event on success.
  - Honeypot spam protection on the client and in the `prospects` REST endpoint.

### Changed

- Booking assets are split into shared styles/tracker/settings and the booking-only `script.js`, so the contact form loads without the booking script.

## [1.2.1] - 2024-12-XX

### Fixed

- **Missing Program Details in Booking Emails**: Fixed issue where booking confirmation emails showed "N/A" for all program details (Program, Age Group, Day, Class)

  - Booking API request now includes full form data (program, preferences, personal info)
  - Enhanced data merging to preserve booking program details
  - Improved email formatting with better handling of empty/null values

- **GitHub Update Detection**: Improved reliability of auto-update detection from GitHub releases
  - Enhanced `force_check_updates()` to properly inject updates into WordPress update system
  - Updates are now immediately available after clicking "Check for Updates"
  - Better cache clearing and update injection
  - Improved logging for debugging update issues

### Technical Details

- Updated `assets/js/script.js` - Enhanced booking request to include complete form data
- Updated `includes/class-rest-api.php`:
  - Improved `get_enhanced_booking_data()` to preserve booking program details
  - Enhanced `format_booking_email_html()` with better fallback logic
  - Improved `check_for_updates()` REST endpoint with better debugging
- Updated `includes/class-github-updater.php`:
  - Enhanced `force_check_updates()` to inject updates into WordPress transient system
  - Added logging to `check_for_updates()` for better debugging

[1.2.1]: https://github.com/Jon3r/pjja-booking/releases/tag/v1.2.1

## [1.2.0] - 2024-12-XX

### Added

- **Professional HTML Email Notifications**:
  - Beautiful, mobile-responsive HTML email templates for booking notifications
  - New email notifications for prospect/contact submissions
  - Organized sections: Contact Information, Program Details, Preferences, Booking Metadata
  - Table-based layout for maximum email client compatibility
  - Inline CSS styling (no external dependencies)

### Changed

- **Email Format**: Replaced plain text emails with `print_r()` output with professional HTML formatting
- **Booking Emails**: Now include all available fields in organized, readable format
- **Prospect Emails**: Now send email notifications (previously only bookings sent emails)

### Technical Details

- Created `format_booking_email_html()` method for booking email templates
- Created `format_prospect_email_html()` method for prospect email templates
- Added `get_enhanced_booking_data()` helper to merge prospect and booking data
- Updated `send_booking_notification()` to use HTML format
- Created `send_prospect_notification()` method
- Enhanced `create_prospect()` to send email notifications

[1.2.0]: https://github.com/Jon3r/pjja-booking/releases/tag/v1.2.0

## [1.1.0] - 2024-12-XX

### Added

- **Form Design Customization**: Complete control over booking form appearance
  - Color customization (buttons, fields, sections)
  - Button text customization
  - Theme integration (automatic color/font inheritance)
  - Custom CSS field for advanced styling

### Technical Details

- Dynamic CSS generation from settings
- Theme color detection via `get_theme_mod()`
- CSS variable system for flexible theming

[1.1.0]: https://github.com/Jon3r/pjja-booking/releases/tag/v1.1.0

## [1.0.0] - 2024-12-19

### Added

- **GitHub Update Integration**: Automatic plugin updates from GitHub releases
  - Checks GitHub Releases API for new versions
  - Displays updates in WordPress admin
  - Configurable via constants in main plugin file
- **Email Testing & Logging**:
  - REST API endpoint for sending test emails (`/test-email`)
  - Email logging system (stores last 50 attempts)
  - Test email buttons in Dashboard and Settings pages
  - Email log display showing success/failure status and error messages
- **CSV Export Functionality**:
  - Export all bookings to CSV format
  - Includes all booking data: contact info, source, medium, class details
  - Excel-compatible format with BOM
  - Accessible from Dashboard Quick Actions

### Changed

- Updated plugin structure to support GitHub updates
- Enhanced email notification system with logging
- Improved admin dashboard with email testing tools

### Technical Details

- Created `includes/class-github-updater.php` for update management
- Added email logging to `includes/class-rest-api.php`
- Implemented CSV export handler in `admin/admin-page.php`
- Added test email UI in both admin pages

[1.0.0]: https://github.com/Jon3r/pjja-booking/releases/tag/v1.0.0
