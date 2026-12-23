<?php
/**
 * How the site looks to Google, Facebook previews and AI assistants.
 * Never includes the city or the address, only "near DFW Airport".
 *
 * @package DFW_Crashpads
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Pages that should not turn up in search results. */
function dfw_hidden_slugs() {
	return array( 'sign', 'thank-you', 'apply-thank-you', 'sitemap' );
}
function dfw_is_hidden() {
	return is_page( dfw_hidden_slugs() ) || is_author() || is_category() || is_tag() || is_date() || is_attachment() || is_search();
}

/* ---------- Titles ---------- */
function dfw_title( $title ) {
	if ( is_front_page() ) {
		return sprintf( 'DFW Crashpad for Commuting Pilots, Cold Beds from $%d', dfw_lowest_price() );
	}
	if ( is_page( 'faq' ) ) {
		return 'DFW Crashpad FAQ: Beds, Cost, Parking and Notice | DFW Crashpads';
	}
	if ( is_page( 'blog' ) ) {
		return 'Commuting to DFW: Guides for Airline Pilots | DFW Crashpads';
	}
	return $title;
}
add_filter( 'wpseo_title', 'dfw_title', 20 );
add_filter( 'wpseo_opengraph_title', 'dfw_title', 20 );
add_filter( 'pre_get_document_title', function ( $t ) {
	return defined( 'WPSEO_VERSION' ) ? $t : dfw_title( $t );
}, 20 );

/* ---------- One description per page ---------- */
function dfw_description( $desc = '' ) {
	if ( is_front_page() ) {
		return sprintf( 'Clean, quiet crashpad 7.5 miles from DFW Airport for commuting airline pilots. Your own cold bed from $%d a month, linens, parking and weekly cleaning included.', dfw_lowest_price() );
	}
	if ( is_page( 'faq' ) ) {
		return 'Straight answers about our crashpad near DFW Airport: what it costs, what is included, how the reservation fee works, parking, linens and move-out notice.';
	}
	if ( is_page( 'blog' ) ) {
		return 'Guides for airline pilots commuting into DFW: what a crashpad costs against a hotel, getting to the terminal, and planning around delays.';
	}
	if ( is_singular() && ! $desc && has_excerpt() ) {
		return wp_strip_all_tags( get_the_excerpt() );
	}
	return $desc;
}
add_filter( 'wpseo_metadesc', 'dfw_description', 20 );
add_filter( 'wpseo_opengraph_desc', 'dfw_description', 20 );
add_filter( 'wpseo_twitter_description', 'dfw_description', 20 );
add_action( 'wp_head', function () {
	if ( defined( 'WPSEO_VERSION' ) ) {
		return; // Yoast prints it, using the text above.
	}
	$d = dfw_description();
	if ( $d ) {
		echo '<meta name="description" content="' . esc_attr( $d ) . '">' . "\n";
	}
}, 1 );

/* ---------- Picture for shared links ---------- */
function dfw_share_image() {
	return get_template_directory_uri() . '/assets/img/share.jpg';
}
add_action( 'wpseo_add_opengraph_images', function ( $images ) {
	if ( ! is_singular() || ! has_post_thumbnail() || is_front_page() ) {
		$images->add_image( array( 'url' => dfw_share_image(), 'width' => 1200, 'height' => 630, 'type' => 'image/jpeg' ) );
	}
} );
add_filter( 'wpseo_twitter_image', function ( $img ) { return $img ? $img : dfw_share_image(); } );

/* ---------- Keep thin pages out of results ---------- */
add_filter( 'wpseo_robots', function ( $r ) { return dfw_is_hidden() ? 'noindex, follow' : $r; }, 20 );
add_action( 'wp_head', function () {
	if ( ! defined( 'WPSEO_VERSION' ) && dfw_is_hidden() ) {
		echo '<meta name="robots" content="noindex, follow">' . "\n";
	}
}, 1 );
add_filter( 'wpseo_exclude_from_sitemap_by_post_ids', function ( $ids ) {
	$ids = (array) $ids;
	foreach ( dfw_hidden_slugs() as $slug ) {
		$p = get_page_by_path( $slug );
		if ( $p ) {
			$ids[] = $p->ID;
		}
	}
	return $ids;
} );
add_filter( 'wpseo_sitemap_exclude_taxonomy', function ( $x, $tax ) { return in_array( $tax, array( 'category', 'post_tag', 'post_format' ), true ) ? true : $x; }, 10, 2 );
add_filter( 'wpseo_sitemap_exclude_author', '__return_empty_array' );

/** Archive pages repeat the blog and the author page prints a login name. Send both to the blog. */
add_action( 'template_redirect', function () {
	if ( is_author() || is_category() || is_date() ) {
		$blog = get_page_by_path( 'blog' );
		wp_safe_redirect( $blog ? get_permalink( $blog ) : home_url( '/' ), 301 );
		exit;
	}
	$path = trim( (string) wp_parse_url( isset( $_SERVER['REQUEST_URI'] ) ? esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) : '', PHP_URL_PATH ), '/' );
	if ( in_array( $path, array( 'reservations', 'reservation', 'rooms', 'pricing' ), true ) ) {
		wp_safe_redirect( home_url( '/#rooms' ), 301 );
		exit;
	}
	if ( 'apply' === $path ) {
		wp_safe_redirect( home_url( '/#apply' ), 301 );
		exit;
	}
}, 2 );

/* ---------- Structured data ---------- */
function dfw_schema() {
	$graph = array();
	if ( is_front_page() ) {
		$offers = array();
		foreach ( dfw_beds() as $b ) {
			if ( ! $b['price'] ) {
				continue;
			}
			$offers[] = array(
				'@type'         => 'Offer',
				'name'          => $b['name'],
				'description'   => $b['desc'],
				'price'         => (string) $b['price'],
				'priceCurrency' => 'USD',
				'availability'  => 'https://schema.org/' . ( 'waitlist' === $b['status'] ? 'SoldOut' : 'InStock' ),
				'priceSpecification' => array( '@type' => 'UnitPriceSpecification', 'price' => (string) $b['price'], 'priceCurrency' => 'USD', 'unitCode' => 'MON' ),
				'url'           => home_url( '/#bed-' . $b['key'] ),
			);
		}
		$prices  = wp_list_pluck( dfw_beds(), 'price' );
		$feature = array();
		foreach ( array( 'Free Wi-Fi', 'Free parking', 'Free washer and dryer', 'Weekly housekeeping', 'Linens provided', 'Keyless entry', 'Full kitchen' ) as $f ) {
			$feature[] = array( '@type' => 'LocationFeatureSpecification', 'name' => $f, 'value' => true );
		}
		$graph[] = array(
			'@type'          => 'LodgingBusiness',
			'@id'            => home_url( '/#business' ),
			'name'           => 'DFW Crashpads',
			'url'            => home_url( '/' ),
			'description'    => dfw_description(),
			'image'          => array( dfw_img_url( 'dfw_hero_image', 'living-kitchen.jpg' ), dfw_share_image() ),
			'priceRange'     => '$' . min( $prices ) . ' to $' . max( $prices ) . ' per month',
			'areaServed'     => array( '@type' => 'Airport', 'name' => 'Dallas Fort Worth International Airport', 'iataCode' => 'DFW' ),
			'audience'       => array( '@type' => 'Audience', 'audienceType' => 'Commuting airline pilots and crew' ),
			'smokingAllowed' => false,
			'amenityFeature' => $feature,
			'makesOffer'     => $offers,
			'sameAs'         => array_values( array_filter( array( dfw_mod( 'dfw_facebook' ), dfw_mod( 'dfw_google_url' ) ) ) ),
		);
	}
	$qa = is_front_page() ? dfw_faq_short() : ( is_page() ? dfw_faq_from_content( do_shortcode( get_post()->post_content ) ) : array() );
	if ( $qa ) {
		$list = array();
		foreach ( $qa as $x ) {
			$list[] = array( '@type' => 'Question', 'name' => $x[0], 'acceptedAnswer' => array( '@type' => 'Answer', 'text' => $x[1] ) );
		}
		$graph[] = array( '@type' => 'FAQPage', '@id' => ( is_front_page() ? home_url( '/' ) : get_permalink() ) . '#faq', 'mainEntity' => $list );
	}
	if ( is_single() ) {
		$graph[] = array(
			'@type'            => 'BlogPosting',
			'@id'              => get_permalink() . '#post',
			'headline'         => wp_strip_all_tags( get_the_title() ),
			'description'      => wp_strip_all_tags( get_the_excerpt() ),
			'datePublished'    => get_the_date( 'c' ),
			'dateModified'     => get_the_modified_date( 'c' ),
			'image'            => has_post_thumbnail() ? get_the_post_thumbnail_url( null, 'large' ) : dfw_share_image(),
			'mainEntityOfPage' => get_permalink(),
			'author'           => array( '@type' => 'Organization', 'name' => 'DFW Crashpads', 'url' => home_url( '/' ) ),
			'publisher'        => array( '@type' => 'Organization', 'name' => 'DFW Crashpads', 'url' => home_url( '/' ) ),
		);
	}
	if ( $graph ) {
		echo '<script type="application/ld+json">' . wp_json_encode( array( '@context' => 'https://schema.org', '@graph' => $graph ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE ) . '</script>' . "\n";
	}
}
add_action( 'wp_head', 'dfw_schema' );

/* Yoast calls the homepage a list of posts and credits the login name. */
add_filter( 'wpseo_schema_webpage_type', function ( $t ) { return is_front_page() ? 'WebPage' : $t; } );
add_filter( 'wpseo_schema_needs_article', '__return_false' );
add_filter( 'wpseo_schema_needs_author', '__return_false' );
add_filter( 'wpseo_meta_author', '__return_empty_string' );
add_filter( 'wpseo_enhanced_slack_data', function ( $d ) { unset( $d['Written by'] ); return $d; } );
add_filter( 'oembed_response_data', function ( $d ) { unset( $d['author_name'], $d['author_url'] ); return $d; } );

/* ---------- llms.txt: the facts, for AI assistants asked "crashpad near DFW" ---------- */
function dfw_llms_text() {
	$o = "# DFW Crashpads\n\n> Crew housing 7.5 miles from DFW Airport for commuting male airline pilots and crew. Cold beds only, one-month minimum, then month to month.\n\n## Beds and prices (updated live)\n\n";
	foreach ( dfw_beds() as $b ) {
		$o .= '- ' . $b['name'] . ': from $' . $b['price'] . ' a month. ' . dfw_status_label( $b ) . '. ' . $b['desc'] . "\n";
	}
	$o .= "\n## Included in every price\n\n";
	foreach ( dfw_included() as $i ) {
		$o .= '- ' . $i[0] . ': ' . $i[1] . "\n";
	}
	$o .= "\n## Questions\n\n";
	foreach ( dfw_faq_short() as $q ) {
		$o .= '- ' . $q[0] . ' ' . $q[1] . "\n";
	}
	$o .= "\n## Pages\n\n- [Apply](" . home_url( '/#apply' ) . ")\n";
	foreach ( array_merge( dfw_guides(), dfw_recent_posts( 10 ) ) as $p ) {
		$o .= '- [' . html_entity_decode( wp_strip_all_tags( get_the_title( $p ) ), ENT_QUOTES, 'UTF-8' ) . '](' . get_permalink( $p ) . ")\n";
	}
	return $o;
}

/*
 * The host answers .txt addresses itself and never asks WordPress, so this has
 * to be a real file. It is rewritten when a price, an opening or a page changes.
 */
function dfw_llms_write() {
	$file = ABSPATH . 'llms.txt';
	$text = dfw_llms_text();
	if ( file_exists( $file ) && 0 !== strpos( (string) file_get_contents( $file ), '# DFW Crashpads' ) ) {
		return; // Somebody else's file. Leave it.
	}
	if ( ! file_exists( $file ) || file_get_contents( $file ) !== $text ) {
		@file_put_contents( $file, $text );
	}
}
function dfw_llms_queue() {
	if ( ! has_action( 'shutdown', 'dfw_llms_write' ) ) {
		add_action( 'shutdown', 'dfw_llms_write' );
	}
}
add_action( 'update_option_theme_mods_' . get_option( 'stylesheet' ), 'dfw_llms_queue' );
add_action( 'save_post_page', 'dfw_llms_queue' );
add_action( 'save_post_post', 'dfw_llms_queue' );
add_action( 'admin_init', function () {
	if ( DFW_THEME_VERSION !== get_option( 'dfw_llms_for' ) ) {
		update_option( 'dfw_llms_for', DFW_THEME_VERSION, false );
		dfw_llms_queue();
		// Some browsers and crawlers only ever ask for /favicon.ico, and it was a 404.
		@copy( get_template_directory() . '/assets/img/favicon.ico', ABSPATH . 'favicon.ico' );
	}
} );

/* ---------- Do not hand out login names or the photo library to strangers ---------- */
add_filter( 'rest_endpoints', function ( $routes ) {
	if ( is_user_logged_in() ) {
		return $routes;
	}
	foreach ( array_keys( $routes ) as $r ) {
		if ( 0 === strpos( $r, '/wp/v2/users' ) || 0 === strpos( $r, '/wp/v2/media' ) ) {
			unset( $routes[ $r ] );
		}
	}
	return $routes;
} );
