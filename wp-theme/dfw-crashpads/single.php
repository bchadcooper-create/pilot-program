<?php get_header(); ?>
<div class="sheet">
	<div class="wrap reading">
		<?php while ( have_posts() ) : the_post(); $id = get_the_ID(); ?>
			<article <?php post_class( 'entry' ); ?>>
				<p class="crumb"><a href="<?php echo esc_url( home_url( '/blog/' ) ); ?>"><?php esc_html_e( 'Blog', 'dfw-crashpads' ); ?></a></p>
				<h1><?php the_title(); ?></h1>
				<p class="dated"><time datetime="<?php echo esc_attr( get_the_date( 'c' ) ); ?>"><?php echo esc_html( get_the_date() ); ?></time></p>
				<?php the_content(); ?>
			</article>
		<?php endwhile; ?>
		<?php echo dfw_closing(); ?>
		<?php $next = dfw_recent_posts( 3, $id ); if ( $next ) : ?>
		<section class="next">
			<h2><?php esc_html_e( 'Keep reading', 'dfw-crashpads' ); ?></h2>
			<?php foreach ( $next as $p ) : ?>
				<a href="<?php echo esc_url( get_permalink( $p ) ); ?>"><?php echo esc_html( get_the_title( $p ) ); ?></a>
			<?php endforeach; ?>
		</section>
		<?php endif; ?>
	</div>
</div>
<?php get_footer(); ?>
