# Inventory is read-only by default. Apply only after authenticated resumable upload,
# analysis, completion, educator playback and direct Storage rule denial have been tested.
param([switch]$Apply,[switch]$VerifiedUploadAndDownload,[string]$Project='amcgi-bulletin')
$ErrorActionPreference='Stop'
if($Project -ne 'amcgi-bulletin'){throw 'Unexpected project.'}
if($Apply -and !$VerifiedUploadAndDownload){throw 'Verify uploaded and historical video access first.'}
$bucket='amcgi-bulletin.appspot.com'
$token=(& gcloud.cmd auth print-access-token --quiet) -join ''
if($LASTEXITCODE -ne 0 -or !$token){throw 'Cloud authorization unavailable.'}
$headers=@{Authorization='Bearer '+$token.Trim();'x-goog-user-project'=$Project}
$prefixes=@('Simulator_training/MT/MT_result/','Simulator_training/SHT/SHT_result/','Simulator_training/LHT/LHT_result/','Simulator_training/EMT/EMT_result/','contents/video/')
$objects=@()
foreach($prefix in $prefixes){
 $page=$null
 do{
  $url='https://storage.googleapis.com/storage/v1/b/'+$bucket+'/o?projection=full&maxResults=1000&fields=nextPageToken%2Citems(name%2Cgeneration%2Cmetageneration%2Cacl(entity%2Crole)%2Cmetadata)&prefix='+[uri]::EscapeDataString($prefix)
  if($page){$url+='&pageToken='+[uri]::EscapeDataString($page)}
  $result=Invoke-RestMethod -Uri $url -Headers $headers -TimeoutSec 30
  $objects+=@($result.items|Where-Object{$_ -and $_.name -and $_.name.StartsWith($prefix) -and $_.name.Substring($prefix.Length) -match '^[^/]+\.(mp4|avi|mpeg4|m4v|mov|mkv|webm|wmv|mpeg|mpg|m2ts|mxf|3gp|flv|ogv|ts)$' -and $_.name.Substring($prefix.Length) -notmatch '(?:^|[-_\s])(?:demo|lecture|expert|sample|tutorial)(?:[-_\s.]|$)|강의|시범|모범'})
  $page=$result.nextPageToken
 }while($page)
}
$public=@($objects|Where-Object{@($_.acl|Where-Object{$_.entity -in @('allUsers','allAuthenticatedUsers')}).Count})
$withTokens=@($objects|Where-Object{$_.metadata.firebaseStorageDownloadTokens})
[pscustomobject]@{Mode=if($Apply){'Apply'}else{'ReadOnly'};SubmittedVideos=$objects.Count;PublicVideos=$public.Count;VideosWithTokens=$withTokens.Count}|ConvertTo-Json
if(!$Apply){return}
foreach($file in $objects){
 $uri='https://storage.googleapis.com/storage/v1/b/'+$bucket+'/o/'+[uri]::EscapeDataString($file.name)
 $generation='?generation='+[uri]::EscapeDataString([string]$file.generation)
 foreach($entry in @($file.acl|Where-Object{$_.entity -in @('allUsers','allAuthenticatedUsers')})){
  Invoke-RestMethod -Method Delete -Uri ($uri+'/acl/'+$entry.entity+$generation) -Headers $headers -TimeoutSec 30|Out-Null
 }
 if($file.metadata.firebaseStorageDownloadTokens){
  $current=Invoke-RestMethod -Uri ($uri+$generation+'&projection=full') -Headers $headers -TimeoutSec 30
  if($current.generation -ne $file.generation){throw 'Video generation changed.'}
  $metadata=@{}
  foreach($prop in $current.metadata.PSObject.Properties){$metadata[$prop.Name]=$prop.Value}
  $metadata['firebaseStorageDownloadTokens']=$null
  Invoke-RestMethod -Method Patch -Uri ($uri+$generation+'&ifMetagenerationMatch='+$current.metageneration) -Headers $headers -ContentType 'application/json' -Body (@{metadata=$metadata}|ConvertTo-Json -Depth 4 -Compress) -TimeoutSec 30|Out-Null
 }
}
'Video object ACLs and old download tokens updated. Recheck authenticated playback and read-only inventory.'
