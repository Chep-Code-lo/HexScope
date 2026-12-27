rule LocalText : learning {
 meta:
   author = "HexScope"
   description = "Contains the project name"
 strings:
   $name = "HexScope"
 condition:
   $name
}

rule EmptyFile {
 condition:
   filesize == 0
}
