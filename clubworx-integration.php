<?php
/**
 * Plugin Name: Clubworx Integration
 * Plugin URI: https://wordpress.org/plugins/clubworx-integration
 * Description: Trial class booking with ClubWorx API, optional GA4 or GTM analytics, and attribution tracking.
 * Version: 3.5.21
 * Author: Andy Jones
 * Author URI: https://onlyjonesy.com.au
 * License: GPL v2 or later
 * License URI: https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain: clubworx-integration
 * Domain Path: /languages
 * Requires at least: 5.8
 * Requires PHP: 7.4
 */

// Exit if accessed directly
if (!defined('ABSPATH')) {
    exit;
}

// Plugin constants
define('CLUBWORX_INTEGRATION_VERSION', '3.5.21');
define('CLUBWORX_INTEGRATION_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('CLUBWORX_INTEGRATION_PLUGIN_URL', plugin_dir_url(__FILE__));
define('CLUBWORX_INTEGRATION_PLUGIN_FILE', __FILE__);

// GitHub repository - UPDATE THESE VALUES after creating your GitHub repository
// Format: https://github.com/username/repository
define('CLUBWORX_INTEGRATION_GITHUB_USERNAME', '');
define('CLUBWORX_INTEGRATION_GITHUB_REPO', '');

/**
 * Main Plugin Class
 */
class Clubworx_Integration {
    
    /**
     * Single instance of the class
     */
    private static $instance = null;

    /**
     * Ensures GTM noscript iframe is output once (body_open or footer fallback).
     *
     * @var bool
     */
    private static $gtm_noscript_printed = false;
    
    /**
     * Get single instance
     */
    public static function get_instance() {
        if (null === self::$instance) {
            self::$instance = new self();
        }
        return self::$instance;
    }
    
    /**
     * Constructor
     */
    private function __construct() {
        $this->init_hooks();
        $this->load_dependencies();
        // The plugin boots on plugins_loaded, so a plugins_loaded callback
        // registered here at an earlier priority never runs. Upgrade in place.
        $this->maybe_upgrade_database();
    }
    
    /**
     * Initialize WordPress hooks
     */
    private function init_hooks() {
        // Activation and deactivation hooks
        register_deactivation_hook(__FILE__, array($this, 'deactivate'));

        add_action('add_meta_boxes', array($this, 'register_location_meta_box'), 10);
        add_action('save_post', array($this, 'save_location_meta_box'), 10, 2);
        
        // Add shortcodes
        add_shortcode('clubworx_trial_booking', array($this, 'render_booking_form'));
        add_shortcode('clubworx_trial_booking_master', array($this, 'render_master_booking_form'));
        add_shortcode('clubworx_contact_form', array($this, 'render_contact_form'));
        
        // Enqueue scripts and styles
        add_action('wp_enqueue_scripts', array($this, 'enqueue_scripts'));
        
        // Register REST API endpoints
        add_action('rest_api_init', array($this, 'register_rest_routes'));
        
        // Handle CSV export early (before any output)
        add_action('admin_init', array($this, 'handle_csv_export'), 1);
        
        // Add admin menu
        add_action('admin_menu', array($this, 'add_admin_menu'));
        
        // Add settings link on plugins page
        add_filter('plugin_action_links_' . plugin_basename(__FILE__), array($this, 'add_settings_link'));
        
        // Output dynamic CSS for form customization
        add_action('wp_head', array($this, 'output_form_custom_css'), 100);
    }
    
    /**
     * Load plugin dependencies
     */
    private function load_dependencies() {
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-locations.php';
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-smtp-context.php';

        // Load GitHub updater (needed for REST API update checks)
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-github-updater.php';
        Clubworx_GitHub_Updater::get_instance();
        
        // Load REST API endpoints
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-rest-api.php';
        
        // Load admin settings
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-admin-settings.php';
        
        // Initialize components
        Clubworx_REST_API::get_instance();
        Clubworx_Admin_Settings::get_instance();
    }
    
    /**
     * Plugin activation
     */
    public function activate() {
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-locations.php';

        $tz = function_exists('wp_timezone_string') ? wp_timezone_string() : 'UTC';
        if (empty($tz)) {
            $tz = 'UTC';
        }

        $primary = Clubworx_Locations::default_location_data($tz, __('Primary location', 'clubworx-integration'));

        $default_options = array(
            'default_location' => 'primary',
            'locations' => array(
                'primary' => $primary,
            ),
            'github' => array(
                'token' => '',
                'username' => '',
                'repo' => '',
            ),
        );

        add_option('clubworx_integration_settings', $default_options);

        $this->upgrade_bookings_table();

        flush_rewrite_rules();
    }

    /**
     * Migration + DB column for location/account on bookings.
     */
    public function maybe_upgrade_database() {
        require_once CLUBWORX_INTEGRATION_PLUGIN_DIR . 'includes/class-locations.php';
        Clubworx_Locations::migrate_legacy_if_needed();
        $this->upgrade_bookings_table();
    }

    /**
     * Ensure wp_clubworx_bookings can store a location slug.
     * Called on every load: the old plugins_loaded upgrade never ran, so the
     * account column was missing and new Sydney rows failed to insert.
     */
    private function upgrade_bookings_table() {
        if (!class_exists('Clubworx_REST_API')) {
            return;
        }
        Clubworx_REST_API::ensure_bookings_schema();
    }

    /**
     * Meta box: pick default Clubworx location for this page.
     */
    public function register_location_meta_box() {
        $screen = function_exists('get_current_screen') ? get_current_screen() : null;
        if ($screen && method_exists($screen, 'is_block_editor') && $screen->is_block_editor()) {
            return;
        }
        foreach (array('page', 'post') as $type) {
            add_meta_box(
                'clubworx_location_meta',
                __('Clubworx location', 'clubworx-integration'),
                array($this, 'render_location_meta_box'),
                $type,
                'side',
                'default'
            );
        }
    }

    /**
     * @param WP_Post $post
     */
    public function render_location_meta_box($post) {
        wp_nonce_field('clubworx_location_meta_save', 'clubworx_location_meta_nonce');
        $val = get_post_meta($post->ID, Clubworx_Locations::META_KEY, true);
        $locations = Clubworx_Locations::all();
        echo '<p class="description">' . esc_html__('Used when the shortcode does not set account="…". One GA4/GTM container loads per page — pick the location that should own analytics here.', 'clubworx-integration') . '</p>';
        echo '<label for="clubworx_location_select" class="screen-reader-text">' . esc_html__('Location', 'clubworx-integration') . '</label>';
        echo '<select name="clubworx_location_meta" id="clubworx_location_select" class="widefat">';
        echo '<option value="">' . esc_html__('Use site default location', 'clubworx-integration') . '</option>';
        foreach ($locations as $slug => $loc) {
            $label = isset($loc['label']) ? $loc['label'] : $slug;
            echo '<option value="' . esc_attr($slug) . '"' . selected($val, $slug, false) . '>' . esc_html($label) . '</option>';
        }
        echo '</select>';
    }

    /**
     * @param int      $post_id
     * @param WP_Post $post
     */
    public function save_location_meta_box($post_id, $post) {
        if (!isset($_POST['clubworx_location_meta_nonce']) || !wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['clubworx_location_meta_nonce'])), 'clubworx_location_meta_save')) {
            return;
        }
        if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) {
            return;
        }
        if (!current_user_can('edit_post', $post_id)) {
            return;
        }
        if (!isset($_POST['clubworx_location_meta'])) {
            return;
        }
        $raw = sanitize_text_field(wp_unslash($_POST['clubworx_location_meta']));
        if ($raw === '') {
            delete_post_meta($post_id, Clubworx_Locations::META_KEY);
            return;
        }
        $slug = sanitize_key($raw);
        $all = Clubworx_Locations::all();
        if (!isset($all[$slug])) {
            return;
        }
        update_post_meta($post_id, Clubworx_Locations::META_KEY, $slug);
    }
    
    /**
     * Plugin deactivation
     */
    public function deactivate() {
        // Flush rewrite rules
        flush_rewrite_rules();
    }
    
    /**
     * Enqueue plugin scripts and styles
     */
    public function enqueue_scripts() {
        // Only load on pages where the shortcode appears directly in post_content.
        // Pages that embed the shortcode via a page builder call enqueue_booking_assets()
        // directly from render_booking_form() instead.
        global $post;
        if (!is_a($post, 'WP_Post') || !$this->page_has_booking_shortcode($post)) {
            return;
        }
        if ($this->page_has_trial_booking_shortcode($post)) {
            $this->enqueue_booking_assets();
        }
        if (has_shortcode($post->post_content, 'clubworx_contact_form')) {
            $this->enqueue_contact_form_assets();
        }
    }

    /**
     * Register and enqueue all scripts/styles needed by the booking form.
     * Safe to call multiple times — wp_enqueue_* is idempotent.
     */
    public function enqueue_booking_assets() {
        $this->enqueue_shared_form_assets();

        wp_enqueue_script(
            'clubworx-gsap',
            CLUBWORX_INTEGRATION_PLUGIN_URL . 'assets/js/vendor/gsap.min.js',
            array(),
            '3.12.7',
            true
        );

        wp_enqueue_script(
            'clubworx-booking-script',
            CLUBWORX_INTEGRATION_PLUGIN_URL . 'assets/js/script.js',
            array('clubworx-attribution-tracker', 'clubworx-gsap'),
            CLUBWORX_INTEGRATION_VERSION,
            true
        );
    }

    /**
     * Scripts/styles for the contact form shortcode (no booking script).
     * Safe to call multiple times.
     */
    public function enqueue_contact_form_assets() {
        $this->enqueue_shared_form_assets();

        wp_enqueue_script(
            'clubworx-contact-form',
            CLUBWORX_INTEGRATION_PLUGIN_URL . 'assets/js/contact-form.js',
            array('clubworx-attribution-tracker'),
            CLUBWORX_INTEGRATION_VERSION,
            true
        );
    }

    /**
     * Styles, per-location CSS, attribution tracker, settings and analytics shared by all forms.
     */
    private function enqueue_shared_form_assets() {
        static $done = false;
        if ($done) {
            return;
        }
        $done = true;

        wp_enqueue_style(
            'clubworx-booking-styles',
            CLUBWORX_INTEGRATION_PLUGIN_URL . 'assets/css/styles.css',
            array(),
            CLUBWORX_INTEGRATION_VERSION
        );

        // Attach per-location custom CSS inline so it loads even when the shortcode
        // is inside a page builder (where output_form_custom_css wp_head check misses it).
        $custom_css = '';
        foreach (Clubworx_Locations::all() as $slug => $loc) {
            $custom_css .= $this->build_single_location_form_css($slug, $loc);
        }
        $custom_css .= $this->build_master_form_base_css();
        if ($custom_css) {
            wp_add_inline_style('clubworx-booking-styles', $custom_css);
        }

        wp_enqueue_script(
            'clubworx-attribution-tracker',
            CLUBWORX_INTEGRATION_PLUGIN_URL . 'assets/js/attribution-tracker.js',
            array(),
            CLUBWORX_INTEGRATION_VERSION,
            true
        );

        wp_localize_script('clubworx-attribution-tracker', 'clubworxBookingSettings', $this->get_public_script_settings());

        $this->add_analytics_output();
    }

    /**
     * Flat script payload for one location (analytics + branding).
     *
     * @param array<string,mixed> $loc
     * @return array<string,mixed>
     */
    private function build_public_location_payload($loc) {
        $host = parse_url(home_url(), PHP_URL_HOST);
        $a = isset($loc['analytics']) && is_array($loc['analytics']) ? $loc['analytics'] : array();
        $b = isset($loc['branding']) && is_array($loc['branding']) ? $loc['branding'] : array();
        $mode = isset($a['mode']) ? $a['mode'] : 'none';

        return array(
            'analyticsMode' => in_array($mode, array('none', 'ga4', 'gtm'), true) ? $mode : 'none',
            'ga4MeasurementId' => isset($a['ga4_measurement_id']) ? $a['ga4_measurement_id'] : '',
            'gtmContainerId' => isset($a['gtm_container_id']) ? $a['gtm_container_id'] : '',
            'ga4DebugMode' => !empty($a['ga4_debug_mode']),
            'ga4Currency' => isset($a['ga4_currency']) ? $a['ga4_currency'] : 'USD',
            'facebookPixelId' => isset($a['facebook_pixel_id']) ? preg_replace('/\D/', '', (string) $a['facebook_pixel_id']) : '',
            'clubDisplayName' => isset($b['club_display_name']) ? $b['club_display_name'] : get_bloginfo('name'),
            'clubWebsiteUrl' => isset($b['club_website_url']) ? $b['club_website_url'] : home_url('/'),
            'postBookingRedirectUrl' => isset($b['post_booking_redirect_url']) ? $b['post_booking_redirect_url'] : '',
            'trialEventIntro' => isset($b['trial_event_description_intro']) ? $b['trial_event_description_intro'] : __('Trial class', 'clubworx-integration'),
            'icsUidDomain' => isset($b['ics_uid_domain']) ? $b['ics_uid_domain'] : ($host ? $host : 'localhost'),
        );
    }

    /**
     * Settings exposed to front-end scripts (attribution + booking).
     *
     * @return array<string,mixed>
     */
    private function get_public_script_settings() {
        global $post;
        $post_id = is_a($post, 'WP_Post') ? (int) $post->ID : 0;
        $default_slug = Clubworx_Locations::get_default_slug();

        $locations_payload = array();
        foreach (Clubworx_Locations::all() as $slug => $loc) {
            $locations_payload[$slug] = $this->build_public_location_payload($loc);
        }

        $resolved = Clubworx_Locations::resolve_slug_for_post($post_id ? $post_id : null);
        $resolved_payload = isset($locations_payload[$resolved])
            ? $locations_payload[$resolved]
            : ($locations_payload[$default_slug] ?? reset($locations_payload));

        $base = array(
            'ajaxUrl' => admin_url('admin-ajax.php'),
            'restUrl' => rest_url('clubworx/v1/'),
            'restNonce' => wp_create_nonce('wp_rest'),
            'defaultLocation' => $default_slug,
            'locations' => $locations_payload,
            'locationLabels' => array_map(function ($loc) {
                return isset($loc['label']) ? $loc['label'] : '';
            }, Clubworx_Locations::all()),
        );

        if (!is_array($resolved_payload)) {
            $resolved_payload = array(
                'analyticsMode' => 'none',
                'ga4MeasurementId' => '',
                'gtmContainerId' => '',
                'ga4DebugMode' => false,
                'ga4Currency' => 'USD',
                'facebookPixelId' => '',
                'clubDisplayName' => get_bloginfo('name'),
                'clubWebsiteUrl' => home_url('/'),
                'postBookingRedirectUrl' => '',
                'trialEventIntro' => __('Trial class', 'clubworx-integration'),
                'icsUidDomain' => parse_url(home_url(), PHP_URL_HOST) ?: 'localhost',
            );
        }

        return array_merge($base, $resolved_payload);
    }

    /**
     * Load either direct GA4 (gtag) or GTM — never both (avoids duplicate GA4 hits).
     */
    private function add_analytics_output() {
        global $post;
        $post_id = is_a($post, 'WP_Post') ? (int) $post->ID : 0;
        $slug = Clubworx_Locations::resolve_slug_for_post($post_id ? $post_id : null);
        $loc = Clubworx_Locations::get($slug);
        if ($loc === null) {
            return;
        }
        $a = isset($loc['analytics']) && is_array($loc['analytics']) ? $loc['analytics'] : array();
        $mode = isset($a['mode']) ? $a['mode'] : 'none';

        if ($mode === 'ga4') {
            $measurement_id = isset($a['ga4_measurement_id']) ? trim($a['ga4_measurement_id']) : '';
            if ($measurement_id === '') {
                return;
            }
            $debug_mode = !empty($a['ga4_debug_mode']);

            add_action(
                'wp_head',
                function () use ($measurement_id, $debug_mode) {
                    ?>
            <!-- Clubworx Integration — GA4 (direct) -->
            <script async src="https://www.googletagmanager.com/gtag/js?id=<?php echo esc_attr($measurement_id); ?>"></script>
            <script>
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '<?php echo esc_js($measurement_id); ?>', {
                    debug_mode: <?php echo $debug_mode ? 'true' : 'false'; ?>,
                    send_page_view: true,
                    allow_google_signals: true,
                    allow_ad_personalization_signals: true,
                    custom_map: {
                        'custom_lead_source': 'lead_source',
                        'custom_utm_source': 'utm_source',
                        'custom_utm_medium': 'utm_medium',
                        'custom_utm_campaign': 'utm_campaign',
                        'custom_program_interest': 'program_interest',
                        'custom_contact_key': 'contact_key'
                    }
                });
            </script>
                    <?php
                },
                5
            );
            return;
        }

        if ($mode === 'gtm') {
            $gtm = isset($a['gtm_container_id']) ? trim($a['gtm_container_id']) : '';
            if (!preg_match('/^GTM-[A-Z0-9]+$/', $gtm)) {
                return;
            }

            add_action(
                'wp_head',
                function () use ($gtm) {
                    ?>
            <!-- Clubworx Integration — Google Tag Manager -->
            <script>
                (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
                new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
                j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
                'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
                })(window,document,'script','dataLayer','<?php echo esc_js($gtm); ?>');
            </script>
                    <?php
                },
                1
            );

            add_action('wp_body_open', array($this, 'print_gtm_noscript'), 1);
            add_action('wp_footer', array($this, 'print_gtm_noscript_footer'), 1);
        }
    }

    /**
     * GTM noscript fallback immediately after opening body (preferred).
     */
    public function print_gtm_noscript() {
        if (self::$gtm_noscript_printed) {
            return;
        }
        global $post;
        $post_id = is_a($post, 'WP_Post') ? (int) $post->ID : 0;
        $slug = Clubworx_Locations::resolve_slug_for_post($post_id ? $post_id : null);
        $loc = Clubworx_Locations::get($slug);
        if ($loc === null) {
            return;
        }
        $a = isset($loc['analytics']) && is_array($loc['analytics']) ? $loc['analytics'] : array();
        if (!isset($a['mode']) || $a['mode'] !== 'gtm') {
            return;
        }
        $gtm = isset($a['gtm_container_id']) ? trim($a['gtm_container_id']) : '';
        if (!preg_match('/^GTM-[A-Z0-9]+$/', $gtm)) {
            return;
        }
        self::$gtm_noscript_printed = true;
        echo '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=' . esc_attr($gtm) . '" height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe></noscript>' . "\n";
    }

    /**
     * If the theme does not call wp_body_open(), output GTM noscript once in the footer.
     */
    public function print_gtm_noscript_footer() {
        if (self::$gtm_noscript_printed) {
            return;
        }
        $this->print_gtm_noscript();
    }
    
    /**
     * Register REST API routes
     */
    public function register_rest_routes() {
        // Routes are registered in Clubworx_REST_API class
    }
    
    /**
     * Whether the current page content includes a booking form shortcode.
     *
     * @param WP_Post $post
     * @return bool
     */
    private function page_has_booking_shortcode($post) {
        if (!is_a($post, 'WP_Post')) {
            return false;
        }
        return $this->page_has_trial_booking_shortcode($post)
            || has_shortcode($post->post_content, 'clubworx_contact_form');
    }

    /**
     * Whether the page content includes a trial booking form shortcode (not the contact form).
     *
     * @param WP_Post $post
     * @return bool
     */
    private function page_has_trial_booking_shortcode($post) {
        if (!is_a($post, 'WP_Post')) {
            return false;
        }
        return has_shortcode($post->post_content, 'clubworx_trial_booking')
            || has_shortcode($post->post_content, 'clubworx_trial_booking_master');
    }

    /**
     * Normalize shortcode program="" to a schedule key: adults|teens|kids|women.
     *
     * @param string $raw
     * @return string Empty string when unset/invalid.
     */
    private function normalize_booking_program_attr($raw) {
        $value = strtolower(trim((string) $raw));
        if ($value === '') {
            return '';
        }
        $value = str_replace(array('_', ' '), '-', $value);
        $aliases = array(
            'adults' => 'adults',
            'adult' => 'adults',
            'teens' => 'teens',
            'teen' => 'teens',
            'kids' => 'kids',
            'kid' => 'kids',
            'children' => 'kids',
            'women' => 'women',
            'woman' => 'women',
            'sfb' => 'women',
            'she-fights-back' => 'women',
            'shefightsback' => 'women',
            'womens' => 'women',
        );
        return isset($aliases[$value]) ? $aliases[$value] : '';
    }

    /**
     * Master booking form — all locations (or account list) with a location dropdown.
     *
     * @param array<string,string>|string $atts
     * @return string
     */
    public function render_master_booking_form($atts) {
        if (!is_array($atts)) {
            $atts = array();
        }
        $atts['master'] = 'true';
        if (empty($atts['account'])) {
            $atts['account'] = 'all';
        }
        return $this->render_booking_form($atts);
    }

    /**
     * Whether the booking shortcode should offer multiple locations (gym picker).
     *
     * Program-locked pages such as She Fights Back (`program="sfb"`) default to
     * every configured location unless a single `account="slug"` is set.
     *
     * @param string $account_attr Raw account shortcode attribute.
     * @param bool   $master_attr  Parsed master= boolean.
     * @param string $locked_program Normalized program lock, or ''.
     * @return bool
     */
    private function booking_form_uses_master_locations($account_attr, $master_attr, $locked_program) {
        if ($master_attr) {
            return true;
        }
        $trimmed = strtolower(trim((string) $account_attr));
        if ($trimmed === 'all') {
            return true;
        }
        if ($trimmed !== '' && strpos($trimmed, ',') !== false) {
            return true;
        }
        // [clubworx_trial_booking program="sfb"] → both gyms, not page-default only.
        if ($locked_program !== '' && $trimmed === '') {
            return true;
        }
        return false;
    }

    /**
     * Render booking form shortcode
     */
    public function render_booking_form($atts) {
        // Parse shortcode attributes
        $atts = shortcode_atts(array(
            'show_header' => 'false',
            'account' => '',
            'master' => 'false',
            'program' => '',
        ), $atts, 'clubworx_trial_booking');

        global $post;
        $post_id = is_a($post, 'WP_Post') ? (int) $post->ID : 0;
        $account_attr = isset($atts['account']) ? (string) $atts['account'] : '';
        $clubworx_locked_program = $this->normalize_booking_program_attr(isset($atts['program']) ? $atts['program'] : '');
        $clubworx_master_form = $this->booking_form_uses_master_locations(
            $account_attr,
            filter_var($atts['master'], FILTER_VALIDATE_BOOLEAN),
            $clubworx_locked_program
        );

        if ($clubworx_master_form) {
            $clubworx_location_choices = Clubworx_Locations::filter_master_form_slugs(
                Clubworx_Locations::expand_account_slugs(
                    $account_attr !== '' ? $account_attr : 'all',
                    $post_id ? $post_id : null
                )
            );
            $clubworx_location_slug = '';
        } else {
            $clubworx_location_slug = Clubworx_Locations::resolve_single_account_from_shortcode($account_attr, $post_id ? $post_id : null);
            $clubworx_location_choices = array($clubworx_location_slug);
        }

        $clubworx_all_locations = Clubworx_Locations::all();

        // Ensure assets load even when the shortcode is inside a page builder block
        // (has_shortcode() only scans post_content, missing builder meta).
        $this->enqueue_booking_assets();

        $form_mode = array();
        if ($clubworx_master_form) {
            $form_mode['masterForm'] = true;
            $form_mode['locationChoices'] = $clubworx_location_choices;
        }
        if ($clubworx_locked_program !== '') {
            $form_mode['lockedProgram'] = $clubworx_locked_program;
        }
        if (!empty($form_mode)) {
            wp_localize_script('clubworx-booking-script', 'clubworxBookingFormMode', $form_mode);
        }

        // Start output buffering
        ob_start();

        // Include the booking form template
        include CLUBWORX_INTEGRATION_PLUGIN_DIR . 'templates/booking-form.php';

        // Return the buffered content
        return ob_get_clean();
    }
    
    /**
     * Contact form shortcode: creates a ClubWorx prospect (name, email, phone).
     * [clubworx_contact_form] or [clubworx_contact_form account="slug-one,slug-two"]
     *
     * @param array<string,string>|string $atts
     * @return string
     */
    public function render_contact_form($atts) {
        $atts = shortcode_atts(array(
            'account' => 'all',
        ), $atts, 'clubworx_contact_form');

        global $post;
        $post_id = is_a($post, 'WP_Post') ? (int) $post->ID : 0;

        $account_attr = trim((string) $atts['account']);
        if ($account_attr === '') {
            $account_attr = 'all';
        }

        $expanded = Clubworx_Locations::expand_account_slugs($account_attr, $post_id ? $post_id : null);
        $clubworx_location_choices = Clubworx_Locations::filter_master_form_slugs($expanded);
        if (empty($clubworx_location_choices)) {
            // Single-location sites only have the legacy "primary" slug; keep the form usable.
            $clubworx_location_choices = $expanded;
        }
        $clubworx_location_choices = array_values(array_unique($clubworx_location_choices));
        $clubworx_all_locations = Clubworx_Locations::all();

        // Ensure assets load even when the shortcode is inside a page builder block.
        $this->enqueue_contact_form_assets();

        ob_start();
        include CLUBWORX_INTEGRATION_PLUGIN_DIR . 'templates/contact-form.php';
        return ob_get_clean();
    }

    /**
     * Add admin menu
     */
    public function add_admin_menu() {
        add_menu_page(
            __('Clubworx', 'clubworx-integration'),
            __('Clubworx', 'clubworx-integration'),
            'manage_options',
            'clubworx-integration',
            array($this, 'render_admin_page'),
            'dashicons-calendar-alt',
            30
        );
        
        add_submenu_page(
            'clubworx-integration',
            __('Settings', 'clubworx-integration'),
            __('Settings', 'clubworx-integration'),
            'manage_options',
            'clubworx-integration-settings',
            array($this, 'render_settings_page')
        );
    }
    
    /**
     * Render admin page
     */
    public function render_admin_page() {
        if (class_exists('Clubworx_REST_API')) {
            Clubworx_REST_API::ensure_bookings_schema();
        }
        include CLUBWORX_INTEGRATION_PLUGIN_DIR . 'admin/admin-page.php';
    }
    
    /**
     * Render settings page
     */
    public function render_settings_page() {
        include CLUBWORX_INTEGRATION_PLUGIN_DIR . 'admin/settings-page.php';
    }
    
    /**
     * Add settings link on plugins page
     */
    public function add_settings_link($links) {
        $settings_link = '<a href="' . admin_url('admin.php?page=clubworx-integration-settings') . '">' . __('Settings', 'clubworx-integration') . '</a>';
        array_unshift($links, $settings_link);
        return $links;
    }
    
    /**
     * Handle CSV export - must run before any output
     */
    public function handle_csv_export() {
        // Check if this is a CSV export request
        if (!isset($_GET['export']) || $_GET['export'] !== 'csv') {
            return;
        }
        
        // Check if user has permission
        if (!current_user_can('manage_options')) {
            wp_die(__('You do not have sufficient permissions to access this page.', 'clubworx-integration'));
        }
        
        // Check if we're on the correct admin page
        if (!isset($_GET['page']) || $_GET['page'] !== 'clubworx-integration') {
            return;
        }
        
        global $wpdb;
        $bookings_table = $wpdb->prefix . 'clubworx_bookings';

        if (class_exists('Clubworx_REST_API')) {
            Clubworx_REST_API::ensure_bookings_schema();
        }
        
        // Check if table exists. Underscores are wildcards in LIKE, so escape them.
        $bookings_exist = $wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($bookings_table))) === $bookings_table;
        
        if (!$bookings_exist) {
            wp_die(__('No bookings table found.', 'clubworx-integration'));
        }
        
        $location_filter = isset($_GET['location']) ? sanitize_key(wp_unslash($_GET['location'])) : '';
        if ($location_filter === 'all') {
            $location_filter = '';
        }
        list($loc_where, $loc_args) = class_exists('Clubworx_REST_API')
            ? Clubworx_REST_API::location_filter_sql($location_filter)
            : array('1=1', array());
        $bookings_sql = "SELECT * FROM $bookings_table WHERE $loc_where ORDER BY created_at DESC";
        if (!empty($loc_args)) {
            $bookings = $wpdb->get_results($wpdb->prepare($bookings_sql, $loc_args[0], $loc_args[1]), ARRAY_A);
        } else {
            $bookings = $wpdb->get_results($bookings_sql, ARRAY_A);
        }
        if (!is_array($bookings)) {
            $bookings = array();
        }
        
        // Clear all output buffers to prevent "headers already sent" errors
        while (ob_get_level()) {
            ob_end_clean();
        }
        
        // Disable any output buffering
        if (function_exists('apache_setenv')) {
            @apache_setenv('no-gzip', 1);
        }
        @ini_set('zlib.output_compression', 0);
        
        // Set headers for CSV download
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename=clubworx-bookings-' . date('Y-m-d') . '.csv');
        header('Pragma: no-cache');
        header('Expires: 0');
        header('Cache-Control: must-revalidate, post-check=0, pre-check=0');
        
        // Prevent WordPress from sending any additional headers
        remove_all_actions('admin_head');
        remove_all_actions('admin_footer');
        remove_all_actions('wp_head');
        remove_all_actions('wp_footer');
        
        // Create output stream
        $output = fopen('php://output', 'w');
        
        // Add BOM for Excel compatibility
        fprintf($output, chr(0xEF).chr(0xBB).chr(0xBF));
        
        // CSV headers
        $headers = array('ID', 'Type', 'Account', 'Date', 'First Name', 'Last Name', 'Email', 'Phone', 'Source', 'Medium', 'Class Details', 'Contact Key', 'Event ID');
        fputcsv($output, $headers);
        
        // Add booking data
        foreach ($bookings as $booking) {
            $request_data = json_decode($booking['request_data'], true);
            $account = isset($booking['account']) ? $booking['account'] : 'primary';
            
            $row = array(
                $booking['id'],
                $booking['type'],
                $account,
                $booking['created_at'],
                isset($request_data['first_name']) ? $request_data['first_name'] : '',
                isset($request_data['last_name']) ? $request_data['last_name'] : '',
                isset($request_data['email']) ? $request_data['email'] : '',
                isset($request_data['phone']) ? $request_data['phone'] : '',
                isset($booking['source']) ? $booking['source'] : '',
                isset($booking['medium']) ? $booking['medium'] : '',
                isset($request_data['selectedClass']) ? $request_data['selectedClass'] : (isset($request_data['class']) ? $request_data['class'] : ''),
                isset($request_data['contact_key']) ? $request_data['contact_key'] : '',
                isset($request_data['event_id']) ? $request_data['event_id'] : '',
            );
            
            fputcsv($output, $row);
        }
        
        fclose($output);
        exit;
    }
    
    /**
     * Scoped CSS for one location's form settings (uses data-account).
     *
     * @param string               $slug               Location slug.
     * @param array<string,mixed> $loc                Normalized location.
     * @param string|null          $wrapper_selector   Optional wrapper selector (defaults to data-account scoped).
     * @return string
     */
    private function build_single_location_form_css($slug, $loc, $wrapper_selector = null) {
        $f = isset($loc['form']) && is_array($loc['form']) ? $loc['form'] : array();
        $theme_integration = !empty($f['theme_integration']);
        $theme_colors = array();
        if ($theme_integration) {
            $theme_colors = $this->get_theme_colors();
        }

        $pick = function ($key, $fallback) use ($f) {
            return !empty($f[$key]) ? $f[$key] : $fallback;
        };

        $css_vars = array();
        $css_vars['--clubworx-primary-button-bg'] = $pick('primary_button_bg', ($theme_integration && isset($theme_colors['primary']) ? $theme_colors['primary'] : '#32373c'));
        $css_vars['--clubworx-primary-button-hover'] = $pick('primary_button_hover', ($theme_integration && isset($theme_colors['primary_hover']) ? $theme_colors['primary_hover'] : '#1e2328'));
        $css_vars['--clubworx-primary-button-text'] = $pick('primary_button_text', ($theme_integration && isset($theme_colors['button_text']) ? $theme_colors['button_text'] : '#ffffff'));
        $css_vars['--clubworx-secondary-button-bg'] = $pick('secondary_button_bg', ($theme_integration && isset($theme_colors['secondary']) ? $theme_colors['secondary'] : '#f8f9fa'));
        $css_vars['--clubworx-secondary-button-hover'] = $pick('secondary_button_hover', ($theme_integration && isset($theme_colors['secondary_hover']) ? $theme_colors['secondary_hover'] : '#abb8c3'));
        $css_vars['--clubworx-field-border-color'] = $pick('field_border_color', ($theme_integration && isset($theme_colors['border']) ? $theme_colors['border'] : '#abb8c3'));
        $css_vars['--clubworx-field-focus-color'] = $pick('field_focus_color', ($theme_integration && isset($theme_colors['accent']) ? $theme_colors['accent'] : '#0693e3'));
        $css_vars['--clubworx-field-error-color'] = $pick('field_error_color', '#cf2e2e');
        $css_vars['--clubworx-field-bg-color'] = $pick('field_bg_color', ($theme_integration && isset($theme_colors['background']) ? $theme_colors['background'] : '#ffffff'));
        $css_vars['--clubworx-field-text-color'] = $pick('field_text_color', ($theme_integration && isset($theme_colors['text']) ? $theme_colors['text'] : '#000000'));
        $css_vars['--clubworx-section-bg-color'] = $pick('section_bg_color', ($theme_integration && isset($theme_colors['section_bg']) ? $theme_colors['section_bg'] : '#f8f9fa'));
        $css_vars['--clubworx-section-heading-color'] = $pick('section_heading_color', ($theme_integration && isset($theme_colors['heading']) ? $theme_colors['heading'] : '#000000'));
        $css_vars['--clubworx-label-text-color'] = $pick('label_text_color', ($theme_integration && isset($theme_colors['text']) ? $theme_colors['text'] : '#000000'));
        $css_vars['--clubworx-border-radius'] = $pick('border_radius', '8px');

        $sel = $wrapper_selector !== null
            ? $wrapper_selector
            : '.clubworx-booking-wrapper[data-account="' . esc_attr($slug) . '"]';

        $rule = function ($suffix) use ($sel) {
            return $this->scope_selector($sel, $suffix);
        };

        $css = $sel . ' {' . "\n";
        foreach ($css_vars as $var => $value) {
            $css .= '    ' . $var . ': ' . esc_html($value) . ';' . "\n";
        }
        if ($theme_integration) {
            $css .= '    --clubworx-theme-integration: 1;' . "\n";
        }
        $css .= '}' . "\n";

        $css .= $rule(' .submit-btn') . ' {' . "\n";
        $css .= '    background: var(--clubworx-primary-button-bg) !important;' . "\n";
        $css .= '    color: var(--clubworx-primary-button-text) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .submit-btn:hover') . ' {' . "\n";
        $css .= '    background: var(--clubworx-primary-button-hover) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .btn-secondary') . ' {' . "\n";
        $css .= '    background: var(--clubworx-secondary-button-bg) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .btn-secondary:hover') . ' {' . "\n";
        $css .= '    background: var(--clubworx-secondary-button-hover) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .form-group input') . ",\n" . $rule(' .form-group select') . ",\n" . $rule(' .form-group textarea') . ' {' . "\n";
        $css .= '    border: 2px solid var(--clubworx-field-border-color) !important;' . "\n";
        $css .= '    background-color: var(--clubworx-field-bg-color) !important;' . "\n";
        $css .= '    color: var(--clubworx-field-text-color) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '}' . "\n";

        $field_text = $css_vars['--clubworx-field-text-color'];
        $select_arrow = $this->build_select_arrow_uri($field_text);
        $css .= $rule(' .form-group select') . ",\n" . $rule(' .booking-form select') . ' {' . "\n";
        $css .= '    border: 2px solid var(--clubworx-field-border-color) !important;' . "\n";
        $css .= '    background-color: var(--clubworx-field-bg-color) !important;' . "\n";
        $css .= '    color: var(--clubworx-field-text-color) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '    box-sizing: border-box !important;' . "\n";
        $css .= '    min-height: calc(1rem * 1.5 + 0.875rem * 2 + 4px) !important;' . "\n";
        $css .= '    height: auto !important;' . "\n";
        $css .= '    line-height: 1.5 !important;' . "\n";
        $css .= '    padding: 0.875rem 2.4rem 0.875rem 1rem !important;' . "\n";
        $css .= '    -webkit-appearance: none !important;' . "\n";
        $css .= '    appearance: none !important;' . "\n";
        $css .= '    background-image: ' . $select_arrow . ' !important;' . "\n";
        $css .= '    background-repeat: no-repeat !important;' . "\n";
        $css .= '    background-position: right 0.9rem center !important;' . "\n";
        $css .= '    background-size: 1rem !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .form-group select option') . ' {' . "\n";
        $css .= '    color: var(--clubworx-field-text-color) !important;' . "\n";
        $css .= '    background-color: var(--clubworx-field-bg-color) !important;' . "\n";
        $css .= '}' . "\n";

        $focus_color = $css_vars['--clubworx-field-focus-color'];
        $css .= $rule(' .form-group input:focus') . ",\n" . $rule(' .form-group select:focus') . ",\n" . $rule(' .form-group textarea:focus') . ' {' . "\n";
        $css .= '    border: 2px solid var(--clubworx-field-focus-color) !important;' . "\n";
        $css .= '    box-shadow: 0 0 0 3px rgba(' . $this->hex_to_rgb($focus_color) . ', 0.1) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .form-group input.error') . ",\n" . $rule(' .form-group select.error') . ",\n" . $rule(' .form-group textarea.error') . ' {' . "\n";
        $css .= '    border: 2px solid var(--clubworx-field-error-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .form-section') . ' {' . "\n";
        $css .= '    background-color: var(--clubworx-section-bg-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .form-section h3') . ' {' . "\n";
        $css .= '    color: var(--clubworx-section-heading-color) !important;' . "\n";
        $css .= '    border-bottom-color: var(--clubworx-field-focus-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .form-group label') . ' {' . "\n";
        $css .= '    color: var(--clubworx-label-text-color) !important;' . "\n";
        $css .= '}' . "\n";

        // Multi-step choice cards / week strip follow the same Form Design tokens.
        $css .= $rule(' .clubworx-choice-card') . ' {' . "\n";
        $css .= '    border-color: var(--clubworx-field-border-color) !important;' . "\n";
        $css .= '    background-color: var(--clubworx-field-bg-color) !important;' . "\n";
        $css .= '    color: var(--clubworx-field-text-color) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-day-choice') . ' {' . "\n";
        $css .= '    border-color: var(--clubworx-field-border-color) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-choice-card:hover') . ",\n" . $rule(' .clubworx-day-choice.has-classes:hover') . ' {' . "\n";
        $css .= '    border-color: var(--clubworx-field-focus-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-choice-card.is-selected') . ",\n" . $rule(' .clubworx-choice-card.is-locked') . ' {' . "\n";
        $css .= '    border-color: var(--clubworx-field-focus-color) !important;' . "\n";
        $css .= '    box-shadow: inset 0 0 0 1px var(--clubworx-field-focus-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-day-choice.has-classes') . ' {' . "\n";
        $css .= '    background: var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)) !important;' . "\n";
        $css .= '    border-color: var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)) !important;' . "\n";
        $css .= '    color: #121212 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-day-choice.has-classes .clubworx-day-choice__weekday') . ",\n";
        $css .= $rule(' .clubworx-day-choice.has-classes .clubworx-day-choice__avail') . ",\n";
        $css .= $rule(' .clubworx-day-choice.has-classes .clubworx-day-choice__num') . ' {' . "\n";
        $css .= '    color: #121212 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-day-choice.has-classes.is-selected') . ' {' . "\n";
        $css .= '    border-color: #121212 !important;' . "\n";
        $css .= '    box-shadow: 0 0 0 2px var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)), inset 0 0 0 1px #121212 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-step-progress__list') . ', ' . $rule(' .clubworx-step-progress__item') . ' {' . "\n";
        $css .= '    list-style: none !important;' . "\n";
        $css .= '    padding-left: 0 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-step-progress__item.is-active') . ' {' . "\n";
        $css .= '    background: var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)) !important;' . "\n";
        $css .= '    border-color: var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)) !important;' . "\n";
        $css .= '    color: #121212 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-step-progress__item.is-active .clubworx-step-progress__num') . ' {' . "\n";
        $css .= '    border-color: #fff !important;' . "\n";
        $css .= '    background: #fff !important;' . "\n";
        $css .= '    color: #121212 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-choice-block.is-current') . ' {' . "\n";
        $css .= '    border-color: var(--clubworx-field-focus-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-choice-block.is-current .clubworx-choice-block__title span:first-child') . ' {' . "\n";
        $css .= '    background: var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)) !important;' . "\n";
        $css .= '    border-color: var(--clubworx-primary-button-bg, var(--clubworx-field-focus-color)) !important;' . "\n";
        $css .= '    color: #121212 !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-choice-block__title span:first-child') . ' {' . "\n";
        $css .= '    color: inherit;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-review-summary') . ' {' . "\n";
        $css .= '    border-color: var(--clubworx-field-border-color) !important;' . "\n";
        $css .= '    background-color: var(--clubworx-section-bg-color) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-review-summary dt') . ' {' . "\n";
        $css .= '    color: var(--clubworx-label-text-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-review-summary dd') . ' {' . "\n";
        $css .= '    color: var(--clubworx-field-text-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-book-step h3') . ",\n" . $rule(' .clubworx-choice-block__title') . ' {' . "\n";
        $css .= '    color: var(--clubworx-section-heading-color) !important;' . "\n";
        $css .= '}' . "\n";

        $css .= $rule(' .clubworx-back-btn') . ' {' . "\n";
        $css .= '    background: var(--clubworx-secondary-button-bg) !important;' . "\n";
        $css .= '    border-color: var(--clubworx-field-border-color) !important;' . "\n";
        $css .= '    border-radius: var(--clubworx-border-radius) !important;' . "\n";
        $css .= '    color: var(--clubworx-field-text-color) !important;' . "\n";
        $css .= '}' . "\n";

        if ($theme_integration) {
            $css .= $this->get_theme_integration_css($sel);
        }

        if (!empty($f['custom_css'])) {
            $css .= "\n" . '/* Custom CSS (' . esc_html($slug) . ') */' . "\n";
            $scoped = wp_strip_all_tags($f['custom_css']);
            foreach (preg_split('/\s*,\s*/', $sel) as $part) {
                $part = trim($part);
                if ($part === '') {
                    continue;
                }
                $css .= str_replace('.clubworx-booking-wrapper', $part, $scoped) . "\n";
            }
        }

        return $css;
    }

    /**
     * Base form styles for the master booking form before a location is selected.
     * Uses the first master-form location's Form Design settings so the wrapper
     * matches single-location forms while data-account is still empty.
     *
     * @return string
     */
    private function build_master_form_base_css() {
        $slug = Clubworx_Locations::get_master_form_style_slug();
        $loc = Clubworx_Locations::get($slug);
        if (!$loc) {
            return '';
        }

        $selector = '.clubworx-booking-wrapper--master:not([data-account]), .clubworx-booking-wrapper--master[data-account=""]';
        return $this->build_single_location_form_css($slug, $loc, $selector);
    }

    /**
     * Output dynamic CSS for form customization
     */
    public function output_form_custom_css() {
        global $post;
        if (!is_a($post, 'WP_Post') || !$this->page_has_booking_shortcode($post)) {
            return;
        }

        $css = '<style id="clubworx-booking-custom-css">' . "\n";
        foreach (Clubworx_Locations::all() as $slug => $loc) {
            $css .= $this->build_single_location_form_css($slug, $loc);
        }
        $css .= $this->build_master_form_base_css();
        $css .= $this->get_contact_form_spacing_css();
        $css .= '</style>' . "\n";

        echo $css;
    }
    
    /**
     * Get theme colors from active theme
     */
    private function get_theme_colors() {
        $colors = array();
        
        // Try to get colors from theme mods (common in customizer themes)
        $colors['primary'] = get_theme_mod('primary_color', '');
        $colors['secondary'] = get_theme_mod('secondary_color', '');
        $colors['accent'] = get_theme_mod('accent_color', '');
        $colors['text'] = get_theme_mod('text_color', '');
        $colors['background'] = get_theme_mod('background_color', '');
        
        // Try alternative theme mod names
        if (empty($colors['primary'])) {
            $colors['primary'] = get_theme_mod('color_primary', '');
        }
        if (empty($colors['accent'])) {
            $colors['accent'] = get_theme_mod('color_accent', '');
        }
        
        // Get from CSS custom properties if available (modern themes)
        // This would require parsing CSS, so we'll use a simpler approach
        
        // Check for popular theme support
        $theme = wp_get_theme();
        $theme_name = $theme->get('Name');
        
        // Common theme color locations
        if (function_exists('get_theme_mod')) {
            // Try common WordPress theme color options
            $colors['link_color'] = get_theme_mod('link_color', '');
        }
        
        return $colors;
    }
    
    /**
     * Append a descendant suffix to every selector in a comma-separated list.
     * Concatenating ".a, .b" with " .form-section" would only scope the second
     * selector and would paint the wrapper itself with the first.
     *
     * @param string $selectors
     * @param string $suffix
     * @return string
     */
    private function scope_selector($selectors, $suffix) {
        $scoped = array();
        foreach (preg_split('/\s*,\s*/', $selectors) as $part) {
            $part = trim($part);
            if ($part === '') {
                continue;
            }
            $scoped[] = $part . $suffix;
        }
        return implode(', ', $scoped);
    }

    /**
     * Get theme integration CSS for one wrapper selector.
     *
     * @param string $sel Wrapper selector, possibly comma-separated.
     * @return string
     */
    private function get_theme_integration_css($sel) {
        $css = "\n" . '/* Theme Integration */' . "\n";

        $css .= $sel . ' {' . "\n";
        $css .= '    font-family: inherit;' . "\n";
        $css .= '}' . "\n";

        $css .= $this->scope_selector($sel, ' .booking-card') . ' {' . "\n";
        $css .= '    border: none;' . "\n";
        $css .= '    background: transparent;' . "\n";
        $css .= '    box-shadow: none;' . "\n";
        $css .= '    padding: 0;' . "\n";
        $css .= '    margin: 0;' . "\n";
        $css .= '}' . "\n";

        $css .= $this->scope_selector($sel, ' .main-content') . ' {' . "\n";
        $css .= '    width: 100%;' . "\n";
        $css .= '    max-width: none;' . "\n";
        $css .= '    margin: 0;' . "\n";
        $css .= '    padding: 0;' . "\n";
        $css .= '}' . "\n";

        // One panel in the location's section colour, full width of the
        // shortcode's column. Separate rounded sections were sitting on the
        // location photo as a narrow stack of cards.
        $css .= $this->scope_selector($sel, ' .booking-form') . ' {' . "\n";
        $css .= '    gap: 0;' . "\n";
        $css .= '    width: 100%;' . "\n";
        $css .= '    background-color: var(--clubworx-section-bg-color);' . "\n";
        $css .= '    border-radius: 0;' . "\n";
        $css .= '    padding: 1rem 1.15rem 0.5rem;' . "\n";
        $css .= '}' . "\n";
        $css .= $this->scope_selector($sel, ' .form-section') . ' {' . "\n";
        $css .= '    background: transparent !important;' . "\n";
        $css .= '    border: none !important;' . "\n";
        $css .= '    border-radius: 0 !important;' . "\n";
        $css .= '    box-shadow: none !important;' . "\n";
        $css .= '    margin: 0 0 1.25rem;' . "\n";
        $css .= '    padding: 0.15rem 0;' . "\n";
        $css .= '}' . "\n";
        $css .= $this->scope_selector($sel, ' .form-section h3') . ' {' . "\n";
        $css .= '    margin-bottom: 0.85rem;' . "\n";
        $css .= '}' . "\n";

        return $css;
    }

    /**
     * Contact form spacing and the thank-you message.
     * Printed after per-location rules so it wins over the theme margin on sections.
     *
     * @return string
     */
    private function get_contact_form_spacing_css() {
        $css = "\n" . '/* Contact form */' . "\n";
        $css .= '.clubworx-booking-wrapper.clubworx-contact-wrapper .booking-form {' . "\n";
        $css .= '    gap: 0;' . "\n";
        $css .= '}' . "\n";
        $css .= '.clubworx-booking-wrapper.clubworx-contact-wrapper .form-section {' . "\n";
        $css .= '    margin: 0 0 1rem;' . "\n";
        $css .= '    padding: 0;' . "\n";
        $css .= '}' . "\n";
        $css .= '.clubworx-booking-wrapper.clubworx-contact-wrapper .form-section h3 {' . "\n";
        $css .= '    margin: 0 0 0.75rem;' . "\n";
        $css .= '}' . "\n";
        $css .= '.clubworx-contact-thanks h3,' . "\n";
        $css .= '.clubworx-contact-thanks p {' . "\n";
        $css .= '    color: #ffffff;' . "\n";
        $css .= '}' . "\n";
        return $css;
    }
    
    /**
     * SVG chevron for styled select boxes (stroke matches field text color).
     *
     * @param string $hex Hex color.
     * @return string CSS url() value.
     */
    private function build_select_arrow_uri($hex) {
        $hex = ltrim((string) $hex, '#');
        if (strlen($hex) === 3) {
            $hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        }
        $stroke = '%23' . strtolower($hex);
        return "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none'%3E%3Cpath d='M5 7.5L10 12.5L15 7.5' stroke='{$stroke}' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";
    }

    /**
     * Convert hex color to RGB for rgba() usage
     */
    private function hex_to_rgb($hex) {
        $hex = ltrim($hex, '#');
        if (strlen($hex) == 3) {
            $hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        }
        $r = hexdec(substr($hex, 0, 2));
        $g = hexdec(substr($hex, 2, 2));
        $b = hexdec(substr($hex, 4, 2));
        return $r . ', ' . $g . ', ' . $b;
    }
}

/**
 * Initialize the plugin
 */
function clubworx_integration_init() {
    return Clubworx_Integration::get_instance();
}

/**
 * Activation must be registered while the plugin file is included.
 * Registering it from the constructor is too late: that runs on plugins_loaded,
 * after WordPress has already fired the activation hook.
 */
function clubworx_integration_activate() {
    $plugin = clubworx_integration_init();
    $plugin->activate();
}
register_activation_hook(__FILE__, 'clubworx_integration_activate');

// Start the plugin
add_action('plugins_loaded', 'clubworx_integration_init');

