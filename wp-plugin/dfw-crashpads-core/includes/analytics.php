<?php
/**
 * DFW Crashpads Core: Google Analytics 4.
 *
 * Counts visits and the three things that matter: someone starts the form,
 * someone sends it, someone taps Call or Text. Nothing a visitor types is ever
 * sent, and neither is the rest of the address after "?", apart from the
 * campaign tags Google needs to say where a visit came from.
 *
 * Not loaded for people signed in to WordPress, so we do not count ourselves,
 * and never on the agreement pages, which have private links.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

function dfw_ga_id() {
	$id = get_option( 'dfw_ga_id', 'G-ZRY7TJHKD2' );
	return preg_match( '/^G-[A-Z0-9]{6,14}$/', $id ) ? $id : '';
}

add_action( 'admin_init', function () {
	register_setting( 'dfw_core', 'dfw_ga_id', array( 'sanitize_callback' => function ( $v ) { return strtoupper( trim( sanitize_text_field( $v ) ) ); } ) );
} );

add_action( 'dfw_core_settings_rows', function () {
	?>
	<tr>
		<th><label for="dfw_ga_id">Google Analytics ID</label></th>
		<td><input type="text" class="regular-text" id="dfw_ga_id" name="dfw_ga_id" value="<?php echo esc_attr( get_option( 'dfw_ga_id', 'G-ZRY7TJHKD2' ) ); ?>"><p class="description">Starts with G-. Empty turns Analytics off. Your own visits are not counted while you are signed in to WordPress.</p></td>
	</tr>
	<?php
} );

function dfw_ga_print() {
	$id = dfw_ga_id();
	if ( ! $id || is_user_logged_in() || is_admin() || is_preview() || is_404() ) {
		return;
	}
	?>
<script id="dfw-ga">
(function () {
	var id = <?php echo wp_json_encode( $id ); ?>, q = new URLSearchParams(location.search), keep = new URLSearchParams();
	q.forEach(function (v, k) { if (/^(utm_[a-z_]+|gclid|gbraid|wbraid|fbclid)$/.test(k)) keep.set(k, v); });
	window.dataLayer = window.dataLayer || [];
	window.gtag = function () { dataLayer.push(arguments); };
	gtag('js', new Date());
	gtag('config', id, {
		page_location: location.origin + location.pathname + (keep.toString() ? '?' + keep : ''),
		allow_google_signals: false,
		allow_ad_personalization_signals: false
	});
	/* After the page has drawn, so it never slows the first look. */
	function load() {
		if (/^(localhost|127\.)/.test(location.hostname)) return; // Test copies do not count.
		var s = document.createElement('script');
		s.async = true;
		s.src = 'https://www.googletagmanager.com/gtag/js?id=' + id;
		document.head.appendChild(s);
	}
	function soon() { 'requestIdleCallback' in window ? requestIdleCallback(load, { timeout: 1500 }) : setTimeout(load, 300); }
	document.readyState === 'complete' ? soon() : addEventListener('load', soon);

	function store(k, v) { try { if (v === undefined) { v = sessionStorage.getItem(k); sessionStorage.removeItem(k); return v; } sessionStorage.setItem(k, v); } catch (e) { return null; } }

	/* Sent: counted on the thank-you page, once, and only if the form was really used. */
	if (/^\/(apply-)?thank-you\/?$/.test(location.pathname)) {
		var bed = store('dfw_sent');
		if (bed) gtag('event', 'generate_lead', { bed: bed });
	}
	var started = false;
	document.addEventListener('input', function (e) {
		if (!started && e.target.closest && e.target.closest('form.dfw-apply')) { started = true; gtag('event', 'application_start'); }
	});
	/* The form sends itself once the bot check passes, which skips the submit event, so note the bed on the tap. */
	document.addEventListener('click', function (e) {
		var b = e.target.closest && e.target.closest('form.dfw-apply [type="submit"]');
		if (b) { var s = document.getElementById('dfw-bed'); store('dfw_sent', (s && s.value) || 'Any available'); return; }
		var a = e.target.closest && e.target.closest('a.dfw-c');
		if (!a) return;
		var h = a.getAttribute('href') || '';
		if (/^(sms|tel|mailto):/.test(h)) gtag('event', 'contact', { method: h.indexOf('sms') === 0 ? 'text' : h.indexOf('tel') === 0 ? 'call' : 'email' });
	}, true);
	document.addEventListener('keydown', function (e) {
		if (e.key === 'Enter' && e.target.closest && e.target.closest('form.dfw-apply input')) { var s = document.getElementById('dfw-bed'); store('dfw_sent', (s && s.value) || 'Any available'); }
	});
})();
</script>
	<?php
}
add_action( 'wp_head', 'dfw_ga_print', 99 );

/** A plain privacy page. Google requires one on any site that uses Analytics. */
function dfw_privacy_page() {
	if ( get_option( 'dfw_privacy_done' ) ) {
		return;
	}
	update_option( 'dfw_privacy_done', 1, false );
	if ( get_page_by_path( 'privacy' ) ) {
		return;
	}
	$p = function ( $t ) { return "<!-- wp:paragraph -->\n<p>" . $t . "</p>\n<!-- /wp:paragraph -->\n\n"; };
	$h = function ( $t ) { return "<!-- wp:heading -->\n<h2 class=\"wp-block-heading\">" . $t . "</h2>\n<!-- /wp:heading -->\n\n"; };
	wp_insert_post( wp_slash( array(
		'post_type'    => 'page',
		'post_status'  => 'publish',
		'post_title'   => 'Privacy',
		'post_name'    => 'privacy',
		'post_excerpt' => 'What DFW Crashpads collects on this website and what it is used for.',
		'post_content' =>
			$h( 'When you apply' )
			. $p( 'We keep what you put on the application: your name, phone number and anything else you choose to add. We use it to contact you and arrange your stay. We do not sell it.' )
			. $h( 'When you look around' )
			. $p( 'We use Google Analytics to count visits, see how people found us, and see which pages help. It uses cookies and collects things like your device type and general location. We do not send Google your name, phone number, email or anything you type. Ad personalization is turned off. You can block it with <a href="https://tools.google.com/dlpage/gaoptout">Google\'s opt-out add-on</a>, and the site works the same without it. Google explains <a href="https://policies.google.com/technologies/partner-sites">how it uses this information</a>.' )
			. $h( 'Bot check' )
			. $p( 'The application form uses Cloudflare Turnstile to keep out automated spam. Cloudflare looks at your browser and connection to do that.' )
			. $h( 'Your information' )
			. $p( 'Want to see or delete what we have about you? [dfw_phone label="Call or text us"] or [dfw_email label="send an email"].' ),
	) ) );
}
add_action( 'admin_init', 'dfw_privacy_page' );
