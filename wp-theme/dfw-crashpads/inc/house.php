<?php
/**
 * What the site says about the house: beds, prices, availability, photos,
 * questions. Every template and shortcode reads from here, so a price changed
 * in the phone app changes everywhere on the site at once.
 *
 * @package DFW_Crashpads
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/* =========================================================
 * Beds
 * ======================================================= */

/** Every bed category with its live price and availability. */
function dfw_beds() {
	$info = array(
		'top'     => array( 'Top bunk', 'top-bunk.jpg', 1000, 616, 'Top bunks with privacy curtains drawn' ),
		'bottom'  => array( 'Bottom bunk', 'bottom-bunk.jpg', 1000, 750, 'Bottom bunk made up with pillow, blanket and towel' ),
		'semi'    => array( 'Semi-private', 'semi-private.jpg', 450, 600, 'Two single beds in the semi-private room' ),
		'private' => array( 'Private', '', 0, 0, 'Private room' ),
	);
	$out = array();
	foreach ( $info as $key => $i ) {
		$status = dfw_mod( 'dfw_avail_' . $key );
		if ( ! in_array( $status, array( 'now', 'soon', 'waitlist' ), true ) ) {
			$status = 'now';
		}
		$custom = get_theme_mod( 'dfw_img_' . $key );
		$out[ $key ] = array(
			'key'    => $key,
			'name'   => $i[0],
			'price'  => (int) dfw_mod( 'dfw_price_' . $key ),
			'desc'   => dfw_mod( 'dfw_desc_' . $key ),
			'status' => $status,
			'note'   => dfw_mod( 'dfw_avail_' . $key . '_note' ),
			'img'    => $custom ? $custom : ( $i[1] ? get_template_directory_uri() . '/assets/img/' . $i[1] : '' ),
			'w'      => $custom ? 0 : $i[2],
			'h'      => $custom ? 0 : $i[3],
			'alt'    => $i[4],
		);
	}
	return $out;
}

/** Beds someone can book now or soon. */
function dfw_open_beds() {
	return array_filter( dfw_beds(), function ( $b ) { return 'waitlist' !== $b['status']; } );
}

/** Lowest price on the site. */
function dfw_lowest_price() {
	$p = array_filter( wp_list_pluck( dfw_beds(), 'price' ) );
	return $p ? min( $p ) : 0;
}

/** "Open now", "Opening Jan 1", "Waitlist". */
function dfw_status_label( $bed ) {
	if ( 'waitlist' === $bed['status'] ) {
		return __( 'Waitlist', 'dfw-crashpads' );
	}
	if ( 'soon' === $bed['status'] ) {
		return $bed['note'] ? $bed['note'] : __( 'Opening soon', 'dfw-crashpads' );
	}
	return __( 'Open now', 'dfw-crashpads' );
}

/* =========================================================
 * Airfield signs
 * On an airfield, yellow letters on black tell you where you are and black
 * letters on yellow tell you where to go. The site uses them the same way.
 * ======================================================= */

/** The solid arrow used on taxiway signs. $dir: up, down, right. */
function dfw_arrow( $dir = 'right' ) {
	$turn = array( 'right' => 0, 'down' => 90, 'up' => -90, 'downright' => 45 );
	$deg  = isset( $turn[ $dir ] ) ? $turn[ $dir ] : 0;
	return '<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path transform="rotate(' . $deg . ' 12 12)" d="M2 9.6h10.4V4L22 12l-9.6 8v-5.6H2z"/></svg>';
}

/** The logo: a location sign and a direction sign, side by side. */
function dfw_logo( $tag = 'a' ) {
	$inner = '<span class="sign sign-here">DFW</span> <span class="sign sign-go">Crashpads</span>';
	if ( 'a' === $tag ) {
		return '<a class="logo" href="' . esc_url( home_url( '/' ) ) . '" rel="home">' . $inner . '</a>';
	}
	return '<span class="logo">' . $inner . '</span>';
}

/** The sign array in the hero: where you are, then every bed that is open. */
function dfw_sign_array() {
	$open = dfw_open_beds();
	$home = is_front_page() ? '' : home_url( '/' );
	$out  = '<div class="signs' . ( count( $open ) > 2 ? ' signs-many' : '' ) . '"><span class="sign sign-here">DFW <small>7.5 mi</small></span>';
	foreach ( $open as $b ) {
		$out .= '<a class="sign sign-go" href="' . esc_url( $home . '#bed-' . $b['key'] ) . '"><span>' . esc_html( $b['name'] ) . ' <small>$' . (int) $b['price'] . '</small></span>' . dfw_arrow( 'down' ) . '</a>';
	}
	if ( ! $open ) {
		$out .= '<a class="sign sign-go" href="' . esc_url( dfw_apply_href() ) . '"><span>' . esc_html__( 'Join the waitlist', 'dfw-crashpads' ) . '</span>' . dfw_arrow( 'down' ) . '</a>';
	}
	return $out . '</div>';
}

/* =========================================================
 * What every price includes
 * ======================================================= */
function dfw_included() {
	return array(
		array( __( 'Bed', 'dfw-crashpads' ), __( 'Yours alone for the whole month. 8-inch memory foam mattress, with a privacy curtain on every bunk.', 'dfw-crashpads' ) ),
		array( __( 'Linens', 'dfw-crashpads' ), __( 'Pillow, sheets, blanket and towel, made up before you arrive.', 'dfw-crashpads' ) ),
		array( __( 'Front door', 'dfw-crashpads' ), __( 'Unlocks with your phone at any hour. No keys or lockbox.', 'dfw-crashpads' ) ),
		array( __( 'Bathrooms', 'dfw-crashpads' ), __( 'Two. On a typical night that is about two people to a bathroom.', 'dfw-crashpads' ) ),
		array( __( 'Cleaning', 'dfw-crashpads' ), __( 'Professional cleaners every week for the kitchen, bathrooms and living areas.', 'dfw-crashpads' ) ),
		array( __( 'Parking', 'dfw-crashpads' ), __( 'Room for 7 cars at the house and more on the street.', 'dfw-crashpads' ) ),
		array( __( 'Kitchen', 'dfw-crashpads' ), __( 'Full kitchen with your own pantry and fridge space. Groceries are within walking distance.', 'dfw-crashpads' ) ),
		array( __( 'Laundry', 'dfw-crashpads' ), __( 'Free washer and dryer, plus an iron and ironing board. Bring your own detergent.', 'dfw-crashpads' ) ),
		array( __( 'Living space', 'dfw-crashpads' ), __( 'Two living rooms, Wi-Fi and streaming TV. Bike and jogging trails nearby.', 'dfw-crashpads' ) ),
		array( __( 'Utilities', 'dfw-crashpads' ), __( 'All of them. There is no second bill.', 'dfw-crashpads' ) ),
	);
}

/* =========================================================
 * Photos
 * ======================================================= */
function dfw_photos() {
	return array(
		array( 'front-living.jpg', 1200, 900, __( 'Front living room with a fireplace and sofas', 'dfw-crashpads' ), 'wide' ),
		array( 'bunks.jpg', 450, 600, __( 'Bunks with every privacy curtain closed', 'dfw-crashpads' ), 'tall' ),
		array( 'kitchen.jpg', 800, 480, __( 'Kitchen with a full-size fridge, stove, microwave and coffee maker', 'dfw-crashpads' ), '' ),
		array( 'living-2.jpg', 800, 600, __( 'Second living room, seen from the kitchen counter', 'dfw-crashpads' ), '' ),
		array( 'bunks-made.jpg', 1200, 882, __( 'Bunk room with beds made up and towels out', 'dfw-crashpads' ), 'wide' ),
		array( 'bathroom.jpg', 600, 800, __( 'Bathroom with vanity and shower', 'dfw-crashpads' ), 'tall' ),
		array( 'front-room.jpg', 600, 800, __( 'Dining table looking into the front living room', 'dfw-crashpads' ), 'tall' ),
		array( 'laundry.jpg', 900, 786, __( 'Washer and dryer', 'dfw-crashpads' ), 'extra' ),
		array( 'shower.jpg', 800, 1011, __( 'Tiled tub and shower', 'dfw-crashpads' ), 'extra' ),
	);
}

/* =========================================================
 * Questions
 * The short list shows on the homepage. The FAQ page holds the long one and
 * can be edited in WordPress like any page.
 * ======================================================= */
function dfw_faq_short() {
	return array(
		array( 'Where is it?', 'A house 7.5 miles from DFW Airport, about 15 minutes outside of rush hour. You get the exact address once you are approved.' ),
		array( 'How do I get to the terminal?', 'With an employee parking pass, drive to the South Employee lot. With a rideshare, use the Rental Car Center, which is usually cheaper because it avoids the airport tolls. Free shuttles run to the terminals from both.' ),
		array( 'I am on reserve. Does a bunk work?', 'Yes. Your bed is yours every night of the month, and your phone opens the front door at any hour. If you want more privacy, ask about the semi-private and private rooms.' ),
		array( 'Is it quiet?', 'Quiet time is 9 PM to 9 AM, and people keep it down the rest of the day because someone is usually sleeping before an early report.' ),
		array( 'How many bathrooms are there?', 'Two. On a typical night about four people are at the house, so about two to a bathroom.' ),
		array( 'Who runs it?', 'Chad, an airline captain. He owns the crashpad, runs it himself, and is the one who texts you back.' ),
		array( 'Who can stay?', 'Male airline pilots and crew who commute into DFW and keep a permanent home elsewhere.' ),
		array( 'Is there a long commitment?', 'No. One month to start, then month to month. Give notice by the 15th of your last month. If your airline changes your base after the 15th, tell us within 48 hours of finding out and your notice still counts.' ),
		array( sprintf( 'What is the $%d reservation fee?', (int) dfw_mod( 'dfw_fee' ) ), 'It holds your bed. You get it back when you move out, as long as you stayed at least one paid month and gave notice by the 15th of your last month.' ),
		array( 'How do I pay?', 'Zelle, Apple Pay, Venmo, PayPal or Cash App. Rent is due on the 1st.' ),
		array( 'How fast can I move in?', 'Usually within a day or two of applying: a short phone call, an online signature, the reservation fee, and then door access on your phone.' ),
	);
}

/** Pull question and answer pairs out of a page built with Details blocks. */
function dfw_faq_from_content( $html ) {
	$out = array();
	if ( preg_match_all( '#<details[^>]*>\s*<summary[^>]*>(.*?)</summary>(.*?)</details>#s', $html, $m, PREG_SET_ORDER ) ) {
		foreach ( $m as $x ) {
			$q = trim( wp_strip_all_tags( $x[1] ) );
			$a = trim( preg_replace( '/\s+/', ' ', wp_strip_all_tags( $x[2] ) ) );
			if ( $q && $a ) {
				$out[] = array( $q, $a );
			}
		}
	}
	return $out;
}

/* =========================================================
 * Links between pages
 * ======================================================= */
function dfw_guides() {
	$out = array();
	foreach ( array( 'crashpad-near-dfw-airport', 'crashpad-for-dfw-based-airline-crews', 'cold-bed-crashpad-guide', 'faq' ) as $slug ) {
		$p = get_page_by_path( $slug );
		if ( $p && 'publish' === $p->post_status ) {
			$out[] = $p;
		}
	}
	return $out;
}

/** Newest posts, leaving out the old FAQ that was once saved as a post. */
function dfw_recent_posts( $n = 3, $skip = 0 ) {
	$posts = get_posts( array( 'numberposts' => $n + 3, 'post_status' => 'publish' ) );
	$posts = array_filter( $posts, function ( $p ) use ( $skip ) { return 'faq' !== $p->post_name && $p->ID !== $skip; } );
	return array_slice( array_values( $posts ), 0, $n );
}

/* =========================================================
 * Shortcodes: live facts inside pages and posts
 *   [dfw_price bed="private"]  -> $525
 *   [dfw_rating]               -> 5.0 on Google from 16 reviews
 *   [dfw_night_table]          -> cost per night by nights used
 *   [dfw_calculator]           -> the crashpad or hotel calculator
 * ======================================================= */
add_shortcode( 'dfw_price', function ( $atts ) {
	$atts = shortcode_atts( array( 'bed' => 'top' ), $atts );
	$beds = dfw_beds();
	return isset( $beds[ $atts['bed'] ] ) ? '$' . (int) $beds[ $atts['bed'] ]['price'] : '';
} );

add_shortcode( 'dfw_rating', function () {
	return esc_html( sprintf( '%s on Google from %d reviews', dfw_google_rating(), dfw_google_count() ) );
} );

add_shortcode( 'dfw_night_table', function () {
	$b   = dfw_beds();
	$out = '<figure class="wp-block-table"><table><thead><tr><th>Nights at base per month</th><th>Top bunk ($' . (int) $b['top']['price'] . ')</th><th>Bottom bunk ($' . (int) $b['bottom']['price'] . ')</th></tr></thead><tbody>';
	foreach ( array( 4, 6, 8, 10, 12 ) as $n ) {
		$out .= '<tr><td>' . $n . '</td><td>$' . number_format( $b['top']['price'] / $n, 2 ) . '</td><td>$' . number_format( $b['bottom']['price'] / $n, 2 ) . '</td></tr>';
	}
	return $out . '</tbody></table></figure>';
} );

add_shortcode( 'dfw_calculator', 'dfw_calculator' );

/** Crashpad or hotel: works without JavaScript as plain numbers, live with it. */
function dfw_calculator() {
	$beds   = array_filter( dfw_beds(), function ( $b ) { return $b['price'] > 0; } );
	$nights = 8;
	$hotel  = 100;
	$price  = dfw_lowest_price();
	ob_start();
	?>
	<div class="calc" data-calc>
		<div class="calc-in">
			<label for="calc-bed"><?php esc_html_e( 'Bed', 'dfw-crashpads' ); ?>
				<select id="calc-bed" data-bed>
					<?php foreach ( $beds as $b ) : ?>
						<option value="<?php echo (int) $b['price']; ?>"><?php echo esc_html( $b['name'] . ', $' . $b['price'] ); ?></option>
					<?php endforeach; ?>
				</select>
			</label>
			<label for="calc-nights"><?php esc_html_e( 'Nights at base each month', 'dfw-crashpads' ); ?>
				<span class="calc-range"><input id="calc-nights" data-nights type="range" min="1" max="20" value="<?php echo (int) $nights; ?>"><output for="calc-nights" data-nights-out><?php echo (int) $nights; ?></output></span>
			</label>
			<label for="calc-hotel"><?php esc_html_e( 'What you pay for a hotel, per night with tax', 'dfw-crashpads' ); ?>
				<span class="calc-money"><input id="calc-hotel" data-hotel type="number" inputmode="numeric" enterkeyhint="done" min="0" max="900" value="<?php echo (int) $hotel; ?>"></span>
			</label>
		</div>
		<div class="calc-out" aria-live="polite">
			<div class="calc-row"><span><?php esc_html_e( 'Hotel', 'dfw-crashpads' ); ?></span><strong data-hotel-total>$<?php echo number_format( $nights * $hotel ); ?></strong></div>
			<div class="calc-row"><span><?php esc_html_e( 'Crashpad', 'dfw-crashpads' ); ?></span><strong data-pad-total>$<?php echo number_format( $price ); ?></strong></div>
			<p data-verdict><?php printf( esc_html__( 'The crashpad saves you $%1$s a month and works out to $%2$s a night.', 'dfw-crashpads' ), number_format( $nights * $hotel - $price ), number_format( $price / $nights, 2 ) ); ?></p>
		</div>
	</div>
	<?php
	return ob_get_clean();
}

/* =========================================================
 * Applying
 * The same form sits on the homepage and at the end of every guide, post and
 * the FAQ, so "Apply" never means loading another page.
 * ======================================================= */

/** Does this page carry the form? */
function dfw_has_form() {
	return shortcode_exists( 'dfw_application_form' ) && ( is_front_page() || ( is_singular() && ! is_page( array_merge( dfw_hidden_slugs(), array( 'privacy' ) ) ) ) );
}

function dfw_apply_href() {
	return dfw_has_form() ? '#apply' : home_url( '/#apply' );
}

function dfw_apply_label() {
	return dfw_open_beds() ? __( 'Apply for a bed', 'dfw-crashpads' ) : __( 'Join the waitlist', 'dfw-crashpads' );
}

/** Words already typed when someone would rather text. */
function dfw_text_us( $label, $class = '' ) {
	return dfw_contact_link( 'sms', $label, $class, __( 'Hi, I am a pilot looking for a crashpad bed near DFW. My name is ', 'dfw-crashpads' ) );
}

/** "Beds open now from $330 a month", worked out from what is really open. */
function dfw_open_line() {
	$now  = array_filter( dfw_beds(), function ( $b ) { return 'now' === $b['status'] && $b['price']; } );
	$soon = array_filter( dfw_open_beds(), function ( $b ) { return $b['price']; } );
	if ( $now ) {
		return array( __( 'Open now', 'dfw-crashpads' ), sprintf( __( 'from $%d a month, everything included', 'dfw-crashpads' ), min( wp_list_pluck( $now, 'price' ) ) ) );
	}
	if ( $soon ) {
		return array( __( 'Opening soon', 'dfw-crashpads' ), sprintf( __( 'from $%d a month, everything included', 'dfw-crashpads' ), min( wp_list_pluck( $soon, 'price' ) ) ) );
	}
	return array( __( 'Full right now', 'dfw-crashpads' ), sprintf( __( 'beds from $%d a month, with a waitlist', 'dfw-crashpads' ), dfw_lowest_price() ) );
}

function dfw_rating_line() {
	$count = dfw_google_count();
	$url   = dfw_mod( 'dfw_google_url' );
	if ( $count < 1 ) {
		return '';
	}
	$text = '<strong>' . esc_html( dfw_google_rating() ) . '</strong> ' . esc_html( sprintf( __( 'on Google from %d reviews', 'dfw-crashpads' ), $count ) );
	return '<p class="rating">' . dfw_stars() . ' ' . ( $url ? '<a href="' . esc_url( $url ) . '" rel="noopener">' . $text . '</a>' : $text ) . '</p>';
}

/** Heading, form, then what happens next. The form comes first because people who tap Apply came for it. */
function dfw_apply_block() {
	ob_start();
	?>
	<div class="apply-head">
		<h2><?php echo esc_html( dfw_apply_label() ); ?></h2>
		<p><?php esc_html_e( 'Your name and number are enough. You pay nothing and sign nothing until after we talk.', 'dfw-crashpads' ); ?></p>
	</div>
	<div class="form-panel">
		<?php echo do_shortcode( '[dfw_application_form]' ); ?>
	</div>
	<div class="apply-next">
		<h3><?php esc_html_e( 'What happens next', 'dfw-crashpads' ); ?></h3>
		<ol class="steps">
			<li><strong><?php esc_html_e( 'We text you as soon as we can.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'Within a day at the latest. You pick a time for a short call.', 'dfw-crashpads' ); ?></li>
			<li><strong><?php esc_html_e( 'We talk.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'A short call with Chad, the owner, about your schedule and which bed fits it.', 'dfw-crashpads' ); ?></li>
			<li><strong><?php esc_html_e( 'You sign online.', 'dfw-crashpads' ); ?></strong> <?php printf( esc_html__( 'The $%d reservation fee holds your bed.', 'dfw-crashpads' ), (int) dfw_mod( 'dfw_fee' ) ); ?></li>
			<li><strong><?php esc_html_e( 'You move in.', 'dfw-crashpads' ); ?></strong> <?php esc_html_e( 'Your phone opens the door and your bed is made.', 'dfw-crashpads' ); ?></li>
		</ol>
		<p class="who"><?php echo esc_html( dfw_mod( 'dfw_who_for' ) ); ?></p>
		<p><?php esc_html_e( 'Rather talk first?', 'dfw-crashpads' ); ?> <?php echo dfw_contact_link( 'tel', sprintf( __( 'Call or text %s', 'dfw-crashpads' ), dfw_phone_display() ) ); ?></p>
	</div>
	<?php
	return ob_get_clean();
}

/** The end of every guide, post and the FAQ. */
function dfw_closing() {
	if ( dfw_has_form() ) {
		return '<section class="closing apply" id="apply">' . dfw_apply_block() . '</section>';
	}
	ob_start();
	?>
	<aside class="closing">
		<h2><?php echo dfw_open_beds() ? esc_html__( 'Beds open now', 'dfw-crashpads' ) : esc_html__( 'Get on the waitlist', 'dfw-crashpads' ); ?></h2>
		<?php echo dfw_sign_array(); ?>
		<p><?php esc_html_e( 'Your name and number are enough. We text you back as soon as we can, within a day at the latest.', 'dfw-crashpads' ); ?></p>
		<div class="actions">
			<a class="btn btn-go" href="<?php echo esc_url( dfw_apply_href() ); ?>"><?php echo esc_html( dfw_apply_label() ); ?></a>
			<?php echo dfw_text_us( __( 'Text us', 'dfw-crashpads' ), 'btn btn-line' ); ?>
		</div>
	</aside>
	<?php
	return ob_get_clean();
}

/* =========================================================
 * Contact card, so an unknown number does not get ignored
 * The link is assembled in the browser, like every phone number on the site.
 * ======================================================= */
function dfw_vcard() {
	if ( ! isset( $_GET['dfw_card'] ) ) {
		return;
	}
	$tel = str_replace( 'tel:', '', dfw_phone_link() );
	nocache_headers();
	header( 'Content-Type: text/vcard; charset=utf-8' );
	header( 'Content-Disposition: attachment; filename="DFW-Crashpads.vcf"' );
	header( 'X-Robots-Tag: noindex' );
	echo "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:DFW Crashpads\r\nORG:DFW Crashpads\r\nTEL;TYPE=CELL:" . $tel . "\r\nEMAIL:" . dfw_mod( 'dfw_email' ) . "\r\nURL:" . home_url( '/' ) . "\r\nEND:VCARD\r\n";
	exit;
}
add_action( 'template_redirect', 'dfw_vcard', 1 );

function dfw_vcard_link( $label ) {
	return '<a class="btn btn-line dfw-c" rel="nofollow" href="#contact" data-h="' . esc_attr( base64_encode( home_url( '/?dfw_card=1' ) ) ) . '" data-t="' . esc_attr( base64_encode( $label ) ) . '">' . esc_html( $label ) . '</a>';
}
