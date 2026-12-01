#!/usr/bin/env ruby
# Removes explicit source entries for files that Xcode already compiles through
# a synchronized folder, which would otherwise be built twice. Compares paths
# case-insensitively: macOS reports the folder with different capitalisation
# than the project path uses. Dec 1 2026.
require 'xcodeproj'

PROJ = "#{ENV['HOME']}/Desktop/flightcrewfitness/FlightCrewFitness.xcodeproj"
project = Xcodeproj::Project.open(PROJ)
app = project.targets.find { |t| t.name == 'FlightCrewFitness' }

sync_dirs = project.objects
  .select { |o| o.isa.to_s == 'PBXFileSystemSynchronizedRootGroup' }
  .map { |o| o.respond_to?(:path) ? o.path.to_s : nil }
  .compact.map(&:downcase)
puts "synchronized folders: #{sync_dirs.inspect}"

removed = []
app.source_build_phase.files.dup.each do |bf|
  ref = bf.file_ref
  next if ref.nil?
  full = (ref.respond_to?(:real_path) ? ref.real_path.to_s : ref.path.to_s).downcase
  if sync_dirs.any? { |d| full.start_with?(d + '/') }
    removed << File.basename(ref.path.to_s)
    bf.remove_from_project
  end
end
puts removed.empty? ? "no duplicates found" : "removed from the app target (already compiled by the synchronized folder): #{removed.join(', ')}"

# FCFShared.swift sits outside that folder, so every target needs it explicitly.
shared = project.files.find { |f| f.path.to_s.end_with?('FCFShared.swift') }
if shared.nil?
  puts "WARNING: no FCFShared.swift reference in the project"
else
  project.targets.each do |t|
    unless t.source_build_phase.files_references.include?(shared)
      t.add_file_references([shared])
      puts "added FCFShared.swift to #{t.name}"
    end
  end
end

project.save
project.targets.each do |t|
  names = t.source_build_phase.files.map { |b| b.file_ref && b.file_ref.path.to_s }.compact
  puts "#{t.name}: #{names.empty? ? '(synchronized folder only)' : names.join(', ')}"
end
puts "saved"
