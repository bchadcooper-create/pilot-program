<?php
/**
 * The blog list. Used for the page with the slug "blog".
 *
 * @package DFW_Crashpads
 */
get_header();
?>
<div class="sheet">
	<div class="wrap reading">
		<h1><?php esc_html_e( 'Commuting to DFW', 'dfw-crashpads' ); ?></h1>
		<p class="lead"><?php esc_html_e( 'Costs, delays and getting to the airport, for pilots who live somewhere else.', 'dfw-crashpads' ); ?></p>
		<div class="posts">
			<?php foreach ( dfw_recent_posts( 50 ) as $p ) : ?>
			<article>
				<h2><a href="<?php echo esc_url( get_permalink( $p ) ); ?>"><?php echo esc_html( get_the_title( $p ) ); ?></a></h2>
				<p><?php echo esc_html( wp_strip_all_tags( get_the_excerpt( $p ) ) ); ?></p>
				<time datetime="<?php echo esc_attr( get_the_date( 'c', $p ) ); ?>"><?php echo esc_html( get_the_date( '', $p ) ); ?></time>
			</article>
			<?php endforeach; ?>
		</div>
		<section class="next">
			<h2><?php esc_html_e( 'Guides', 'dfw-crashpads' ); ?></h2>
			<?php foreach ( dfw_guides() as $p ) : ?>
				<a href="<?php echo esc_url( get_permalink( $p ) ); ?>"><?php echo esc_html( get_the_title( $p ) ); ?></a>
			<?php endforeach; ?>
		</section>
		<?php echo dfw_closing(); ?>
	</div>
</div>
<?php get_footer(); ?>
