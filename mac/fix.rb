#!/usr/bin/env ruby
# Checks for, and removes, duplicate source entries created when files that
# Xcode already picks up through a synchronized folder are also added to a
# target explicitly. Reports either way. Dec 1 2026.
require 'xcodeproj'

PROJ = "#{ENV['HOME']}/Desktop/flightcrewfitness/FlightCrewFitness.xcodeproj"
project = Xcodeproj::Project.open(PROJ)
app = project.targets.find { |t| t.name == 'FlightCrewFitness' }

sync = project.objects.select { |o| o.isa.to_s.include?('FileSystemSynchronized') }
puts "synchronized folder objects: #{sync.count}"
sync.each do |o|
  path = o.respond_to?(:path) ? o.path : nil
  puts "   #{o.isa} path=#{path.inspect}"
end

targets_sync = {}
project.targets.each do |t|
  begin
    g = t.respond_to?(:file_system_synchronized_groups) ? t.file_system_synchronized_groups : nil
    targets_sync[t.name] = g && g.map { |x| x.respond_to?(:path) ? x.path : x.isa }
  rescue StandardError
    targets_sync[t.name] = nil
  end
end
puts "targets and their synchronized folders: #{targets_sync.inspect}"

project.targets.each do |t|
  names = t.source_build_phase.files.map { |bf| bf.file_ref && bf.file_ref.path.to_s }
  puts "#{t.name}: #{names.compact.count} explicit sources"
  names.compact.each { |n| puts "     #{n}" }
end

# If the app's own folder is synchronized, anything inside it is already
# compiled; an explicit entry for the same file is a duplicate.
app_sync_paths = sync.map { |o| o.respond_to?(:path) ? o.path.to_s : '' }
removed = []
if app_sync_paths.any? { |p| p == 'FlightCrewFitness' }
  app.source_build_phase.files.dup.each do |bf|
    ref = bf.file_ref
    next if ref.nil?
    p = ref.path.to_s
    full = ref.respond_to?(:real_path) ? ref.real_path.to_s : p
    inside = full.include?('/flightcrewfitness/FlightCrewFitness/')
    if inside
      removed << File.basename(p)
      bf.remove_from_project
    end
  end
end
if removed.empty?
  puts "nothing to remove"
else
  puts "removed duplicate explicit entries from the app target: #{removed.join(', ')}"
end

# Whatever happens, FCFShared.swift lives outside that folder and must stay
# an explicit member of all three targets.
shared = project.files.find { |f| f.path.to_s.end_with?('FCFShared.swift') }
if shared
  project.targets.each do |t|
    unless t.source_build_phase.files_references.include?(shared)
      t.add_file_references([shared])
      puts "re-added FCFShared.swift to #{t.name}"
    end
  end
end

project.save
puts "saved. app sources now: #{app.source_build_phase.files.map { |b| b.file_ref && b.file_ref.path.to_s }.compact.join(', ')}"
