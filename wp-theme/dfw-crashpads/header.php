<!DOCTYPE html>
<html <?php language_attributes(); ?>>
<head>
<meta charset="<?php bloginfo( 'charset' ); ?>">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<?php wp_head(); ?>
</head>
<body <?php body_class(); ?>>
<?php wp_body_open(); ?>
<?php $home = is_front_page() ? '' : home_url( '/' ); ?>
<a class="skip" href="#main"><?php esc_html_e( 'Skip to content', 'dfw-crashpads' ); ?></a>
<header class="site-header">
	<div class="wrap">
		<?php echo dfw_logo(); ?>
		<button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav">
			<span><?php esc_html_e( 'Menu', 'dfw-crashpads' ); ?></span>
			<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5h18M3 12h18M3 17.5h18"/></svg>
		</button>
		<nav id="site-nav" class="site-nav" aria-label="<?php esc_attr_e( 'Main', 'dfw-crashpads' ); ?>">
			<a href="<?php echo esc_url( $home . '#rooms' ); ?>"><?php esc_html_e( 'Beds and prices', 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( $home . '#included' ); ?>"><?php esc_html_e( "What's included", 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( $home . '#photos' ); ?>"><?php esc_html_e( 'Photos', 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( home_url( '/faq/' ) ); ?>"><?php esc_html_e( 'FAQ', 'dfw-crashpads' ); ?></a>
			<a href="<?php echo esc_url( home_url( '/blog/' ) ); ?>"><?php esc_html_e( 'Blog', 'dfw-crashpads' ); ?></a>
			<?php echo dfw_contact_link( 'tel', '', 'nav-phone' ); ?>
			<a class="btn btn-go" href="<?php echo esc_url( $home . '#apply' ); ?>"><?php esc_html_e( 'Apply for a bed', 'dfw-crashpads' ); ?></a>
		</nav>
	</div>
</header>
<main id="main">
